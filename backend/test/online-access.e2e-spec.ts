import type { INestApplication } from "@nestjs/common";
import { scryptSync } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import request from "supertest";

import { bootstrap } from "../src/main";
import {
  createEmptyTestDatabase,
  type SeededTestDatabase,
} from "./prisma-test-database";

describe("Online access", () => {
  const origin = "https://nr.example.test";
  const username = "operador";
  const password = "contraseña-sintética-para-pruebas";
  let db: SeededTestDatabase;
  let app: INestApplication;
  const previousEnv = process.env;

  beforeAll(async () => {
    db = await createEmptyTestDatabase();
    const frontend = join(dirname(db.url.slice(5)), "frontend");
    mkdirSync(frontend);
    writeFileSync(join(frontend, "index.html"), "<main>NR de prueba</main>", "utf8");
    const salt = Buffer.alloc(16, 1);
    const hash = scryptSync(password, salt, 32, {
      N: 32768,
      r: 8,
      p: 3,
      maxmem: 48 * 1024 * 1024,
    });
    process.env = {
      ...previousEnv,
      DATABASE_URL: db.url,
      BACKUP_DIR: join(dirname(db.url.slice(5)), "backups"),
      NODE_ENV: "test",
      HOST: "127.0.0.1",
      PORT: "0",
      NR_DEPLOYMENT_MODE: "online",
      FRONTEND_ORIGIN: origin,
      FRONTEND_DIST_DIR: frontend,
      NR_AUTH_USERNAME: username,
      NR_AUTH_PASSWORD_HASH: `scrypt:${salt.toString("hex")}:${hash.toString("hex")}`,
      NR_FISCAL_ENCRYPTION_KEY: "ab".repeat(32),
    };
    app = await bootstrap();
  });

  afterAll(async () => {
    await app?.close();
    await db?.cleanup();
    process.env = previousEnv;
  });

  const get = (path: string) =>
    request(app.getHttpServer()).get(path).set("Host", "nr.example.test");
  const post = (path: string) =>
    request(app.getHttpServer()).post(path).set("Host", "nr.example.test");

  it("restricts scripts and connections on the compiled app and deep links", async () => {
    for (const path of ["/", "/productos"]) {
      const response = await get(path)
        .set("Accept", "text/html")
        .expect(200)
        .expect("X-Content-Type-Options", "nosniff");

      expect(response.text).toContain("NR de prueba");
      expect(response.headers["content-security-policy"].split("; ")).toEqual(
        expect.arrayContaining([
          "default-src 'none'",
          "script-src 'self'",
          "connect-src 'self'",
          "object-src 'none'",
          "frame-ancestors 'none'",
          "base-uri 'none'",
          "form-action 'self'",
        ]),
      );
    }
  });

  it("authenticates the browser and protects business and fiscal routes", async () => {
    await get("/health").expect(200);
    await get("/health/ready").expect(401);
    await get("/api/products").expect(401);
    await get("/api/backups").expect(401);
    await get("/api/customers").expect(401);
    await get("/api/data-exports/fiscal-documents").expect(401);
    await get("/api/data-exports/audit").expect(401);
    await get("/api/reports/sales").expect(401);
    await post("/api/data-exports/audit")
      .set("Origin", origin)
      .send({ section: "customers", rowCount: 3 })
      .expect(401);
    await get("/api/billing/settings").expect(401);
    await request(app.getHttpServer())
      .get("/api/auth/session")
      .set("Host", "otro.example.test")
      .set("X-Forwarded-Host", "nr.example.test")
      .expect(403);
    await get("/api/auth/session").expect(200, {
      required: true,
      authenticated: false,
    });
    await post("/api/auth/login").send({ username, password }).expect(403);
    await post("/api/auth/login")
      .set("Origin", origin)
      .send({ username, password: "incorrecta" })
      .expect(401);
    const response = await post("/api/auth/login")
      .set("Origin", origin)
      .send({ username, password })
      .expect(200);
    const setCookie = response.headers["set-cookie"][0] as string;
    expect(setCookie).toMatch(/^__Host-nr-session=.+;.*Path=\//i);
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/Secure/i);
    expect(setCookie).toMatch(/SameSite=Strict/i);
    const cookie = setCookie.split(";")[0];
    const csrf = response.body.csrfToken as string;
    expect(csrf).toHaveLength(43);
    await get("/api/auth/session")
      .set("Cookie", cookie)
      .expect(200, response.body);
    await get("/api/products")
      .set("Cookie", cookie)
      .expect(200)
      .expect("Cache-Control", "no-store");
    await get("/api/billing/settings").set("Cookie", cookie).expect(200);
    await get("/api/data-exports/fiscal-documents").set("Cookie", cookie).expect(200);
    await get("/api/reports/sales").set("Cookie", cookie).expect(200);
    const auditRequest = () =>
      post("/api/data-exports/audit")
        .set("Cookie", cookie)
        .set("Origin", origin)
        .set("X-NR-CSRF-Token", csrf);
    await post("/api/data-exports/audit")
      .set("Cookie", cookie)
      .set("Origin", origin)
      .send({ section: "customers", rowCount: 3 })
      .expect(403);
    await auditRequest()
      .send({ section: "customers", rowCount: 3, actor: "invitado" })
      .expect(400);
    await auditRequest().send({ section: "inexistente", rowCount: 3 }).expect(400);
    await get("/api/data-exports/inexistente").set("Cookie", cookie).expect(404);
    await auditRequest().send({ section: "customers", rowCount: 3 }).expect(204);
    const audit = await get("/api/data-exports/audit")
      .set("Cookie", cookie)
      .expect(200)
      .expect("Cache-Control", "no-store");
    expect(audit.body.entries).toEqual([
      {
        id: expect.any(Number),
        section: "customers",
        actor: username,
        rowCount: 3,
        createdAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
      },
      {
        id: expect.any(Number),
        section: "report-sales",
        actor: username,
        rowCount: 0,
        createdAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
      },
      {
        id: expect.any(Number),
        section: "fiscal-documents",
        actor: username,
        rowCount: 0,
        createdAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
      },
    ]);
    await post("/api/backups")
      .set("Cookie", cookie)
      .set("Origin", origin)
      .send({})
      .expect(403);
    await post("/api/backups")
      .set("Cookie", cookie)
      .set("Origin", origin)
      .set("X-NR-CSRF-Token", "x".repeat(43))
      .expect(403);
    await post("/api/auth/logout")
      .set("Cookie", cookie)
      .set("Origin", "https://another.example.test")
      .set("X-NR-CSRF-Token", csrf)
      .expect(403);
    await post("/api/backups")
      .set("Cookie", cookie)
      .set("Origin", origin)
      .set("X-NR-CSRF-Token", csrf)
      .send({})
      .expect(201);
    await post("/api/auth/logout")
      .set("Cookie", cookie)
      .set("Origin", origin)
      .set("X-NR-CSRF-Token", csrf)
      .expect(204);
    await get("/api/products").set("Cookie", cookie).expect(401);
    await get("/api/data-exports/fiscal-documents").set("Cookie", cookie).expect(401);
  });

  it("limits repeated failed sign-in attempts per proxy client address", async () => {
    for (let attempt = 0; attempt < 6; attempt++) {
      await post("/api/auth/login")
        .set("Origin", origin)
        .set("X-NR-Client-IP", "198.51.100.1")
        .send({ username, password: "incorrecta" })
        .expect(401);
    }
    await post("/api/auth/login")
      .set("Origin", origin)
      .set("X-NR-Client-IP", "198.51.100.1")
      .send({ username, password })
      .expect(429);
    await post("/api/auth/login")
      .set("Origin", origin)
      .set("X-NR-Client-IP", "198.51.100.2")
      .send({ username, password })
      .expect(200);
  });
});
