import "reflect-metadata";

import { ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import compression from "compression";
import type { IncomingMessage, ServerResponse } from "node:http";
import { constants as zlib } from "node:zlib";

import { AppModule } from "./app.module";
import { appConfig } from "./config/app.config";
import { configureLocalFrontend } from "./local-frontend";

const browserPolicy = [
  "default-src 'none'",
  "script-src 'self'",
  "connect-src 'self'",
  // Dynamic layout and browser-rendered receipts use inline styles.
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "form-action 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join("; ");

const compressibleDataRoutes = new Set([
  "/api/products",
  "/api/stock",
  "/api/stock/movements",
  "/api/reports/dashboard",
]);

export async function bootstrap(
  { allowLocal = false }: { allowLocal?: boolean } = {},
): Promise<NestExpressApplication> {
  const { online, frontendOrigin, frontendDistDir, port, host } = appConfig();
  if (!online && !allowLocal) {
    throw new Error("El arranque del servidor requiere NR_DEPLOYMENT_MODE=online.");
  }

  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );

  if (online || frontendDistDir) {
    app.use(
      (_request: IncomingMessage, response: ServerResponse, next: () => void) => {
        response.setHeader("Content-Security-Policy", browserPolicy);
        response.setHeader("X-Content-Type-Options", "nosniff");
        next();
      },
    );
  }
  if (!online) {
    app.enableCors({
      origin: frontendOrigin,
      methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type"],
    });
  }

  app.use(
    compression({
      level: zlib.Z_BEST_SPEED,
      brotli: { params: { [zlib.BROTLI_PARAM_QUALITY]: 3 } },
      filter: (request, response) =>
        (request.method === "GET" || request.method === "HEAD") &&
        (request.path.startsWith("/assets/") ||
          compressibleDataRoutes.has(request.path)) &&
        compression.filter(request, response),
    }),
  );
  configureLocalFrontend(app, frontendDistDir);
  await app.listen(port, host);
  app.enableShutdownHooks();
  return app;
}

if (require.main === module) {
  void bootstrap().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
