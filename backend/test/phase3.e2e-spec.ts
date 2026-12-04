import { INestApplication, ValidationPipe } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";

import { AppModule } from "../src/app.module";
import {
  createSeededTestDatabase,
  type SeededTestDatabase,
} from "./prisma-test-database";

describe("Phase 3 endpoints", () => {
  let app: INestApplication;
  let db: SeededTestDatabase;

  beforeAll(async () => {
    db = await createSeededTestDatabase();
    process.env.DATABASE_URL = db.url;

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        forbidNonWhitelisted: true,
      }),
    );
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    await db.cleanup();
  });

  it("serves the local session status and rejects an external host", async () => {
    await request(app.getHttpServer()).get("/api/auth/session").expect(200, {
      required: false,
      authenticated: true,
    });
    await request(app.getHttpServer())
      .get("/api/products")
      .set("Host", "nr.example.test")
      .expect(403);
  });

  it("serves product lookup by barcode", async () => {
    const response = await request(app.getHttpServer())
      .get("/api/products/barcode/7790001000017")
      .expect(200);

    expect(response.body).toMatchObject({
      barcode: "7790001000017",
      name: "Hamburguesas de carne x4",
      costAmountCents: 185000,
      priceAmountCents: 268000,
    });
  });

  it("rejects product payloads with unknown fields", async () => {
    await request(app.getHttpServer())
      .post("/api/products")
      .send({
        barcode: "7790001999999",
        name: "Producto prueba",
        categoryId: "c0",
        supplierId: "s1",
        costAmountCents: 100000,
        priceAmountCents: 150000,
        marginPct: 50,
        physicalStock: 4,
        minStock: 1,
        unexpected: true,
      })
      .expect(400);
  });

  it("does not allow product update to mutate physical stock directly", async () => {
    await request(app.getHttpServer())
      .patch("/api/products/p1")
      .send({ physicalStock: 999 })
      .expect(400);
  });

  it("loads settings for the frontend", async () => {
    const response = await request(app.getHttpServer())
      .get("/api/settings")
      .expect(200);

    expect(response.body).toMatchObject({
      business: {
        name: "Lozano Congelados",
      },
      defaultMarginPct: 45,
      defaultMargin: 45,
    });
    expect(response.body.categories).toHaveLength(9);
    expect(response.body.paymentMethods).toHaveLength(7);
    expect(response.body.paymentMethods[0]).toEqual(
      expect.objectContaining({
        surchargeBasisPoints: expect.any(Number),
        cashHandling: expect.any(Boolean),
      }),
    );
  });

  it("partially updates business settings", async () => {
    await request(app.getHttpServer())
      .patch("/api/settings/business")
      .send({ phone: "+54 11 4000-0000" })
      .expect(200);

    const response = await request(app.getHttpServer())
      .get("/api/settings")
      .expect(200);

    expect(response.body.business.phone).toBe("+54 11 4000-0000");
  });

  it("deletes unused categories and payment methods through settings endpoints", async () => {
    const category = await request(app.getHttpServer())
      .post("/api/settings/categories")
      .send({ name: "Categoría temporal" })
      .expect(201);
    const paymentMethod = await request(app.getHttpServer())
      .post("/api/settings/payment-methods")
      .send({ name: "Pago temporal", enabled: true })
      .expect(201);

    await request(app.getHttpServer())
      .delete(`/api/settings/categories/${category.body.id}`)
      .expect(200)
      .expect((response) => {
        expect(response.body).toEqual({
          id: category.body.id,
          deleted: true,
        });
      });
    await request(app.getHttpServer())
      .delete(`/api/settings/payment-methods/${paymentMethod.body.id}`)
      .expect(200)
      .expect((response) => {
        expect(response.body).toEqual({
          id: paymentMethod.body.id,
          deleted: true,
        });
      });
  });

  it("keeps optional product subcategories scoped to the selected category", async () => {
    const api = () => request(app.getHttpServer());
    const path = "/api/settings/categories";
    const { body: parent } = await api()
      .post(path)
      .send({ name: "Accesorios de prueba" })
      .expect(201);
    const subcategories = `${path}/${parent.id}/subcategories`;
    const { body: subcategory } = await api()
      .post(subcategories)
      .send({ name: " Fundas " })
      .expect(201);
    await api().post(subcategories).send({ name: "Fundas" }).expect(409);
    await api().delete(`${path}/${parent.id}`).expect(409);
    await api()
      .get("/api/settings")
      .expect(200)
      .expect(({ body }) => {
        expect(body.categories).toContainEqual(
          expect.objectContaining({
            id: parent.id,
            subcategories: [{ id: subcategory.id, name: "Fundas" }],
          }),
        );
      });

    const payload = {
      name: "Funda de prueba",
      categoryId: parent.id,
      subcategoryId: subcategory.id,
      costAmountCents: 1000,
      priceAmountCents: 1500,
      marginPct: 50,
      physicalStock: 0,
      minStock: 0,
    };
    await api()
      .post("/api/products")
      .send({ ...payload, categoryId: "c0" })
      .expect(400);
    const { body: product } = await api()
      .post("/api/products")
      .send(payload)
      .expect(201);
    const productPath = `/api/products/${product.id}`;
    const subcategoryPath = `${subcategories}/${subcategory.id}`;
    expect(product.subcategory).toEqual({ id: subcategory.id, name: "Fundas" });
    await api().delete(subcategoryPath).expect(409);
    await api().patch(subcategoryPath).send({ name: "Estuches" }).expect(200);
    await api()
      .patch(productPath)
      .send({ minStock: 2 })
      .expect(200)
      .expect(({ body }) => expect(body.subcategory.name).toBe("Estuches"));
    await api()
      .patch(productPath)
      .send({ categoryId: "c0", subcategoryId: subcategory.id })
      .expect(400);
    await api()
      .patch(productPath)
      .send({ categoryId: "c0" })
      .expect(200)
      .expect(({ body }) => expect(body.subcategory).toBeNull());
    await api().delete(subcategoryPath).expect(200);
    await api().delete(`${path}/${parent.id}`).expect(200);
  });

  it("updates supplier status", async () => {
    await request(app.getHttpServer())
      .patch("/api/suppliers/s2/status")
      .send({ active: false })
      .expect(200);

    const response = await request(app.getHttpServer())
      .get("/api/suppliers?activeOnly=true")
      .expect(200);

    expect(response.body.map((supplier: { id: string }) => supplier.id)).not.toContain(
      "s2",
    );
  });
});
