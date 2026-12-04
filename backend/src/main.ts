import "reflect-metadata";

import { ValidationPipe } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import type { IncomingMessage, ServerResponse } from "node:http";

import { AppModule } from "./app.module";
import type { OnlineConfig } from "./config/online.config";
import { configureLocalFrontend } from "./local-frontend";

export async function bootstrap(): Promise<NestExpressApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const configService = app.get(ConfigService);
  const online = configService.get<OnlineConfig>("online");

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );

  if (online) {
    app.use((_request: IncomingMessage, response: ServerResponse, next: () => void) => {
      response.setHeader("Content-Security-Policy", "frame-ancestors 'none'; base-uri 'self'; object-src 'none'");
      response.setHeader("X-Content-Type-Options", "nosniff");
      next();
    });
  } else {
    app.enableCors({
      origin: configService.get<string>("frontendOrigin") ?? "http://127.0.0.1:8082",
      methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type"],
    });
  }

  configureLocalFrontend(
    app,
    configService.get<string>("frontendDistDir"),
  );

  const port = configService.get<number>("port") ?? 3003;
  const host = configService.get<string>("host") ?? "127.0.0.1";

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
