import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import { Logger } from "nestjs-pino";
import { AppModule } from "./app.module.js";
import type { AppConfig } from "./config/config.js";

/** Builds the fully configured app. Shared by main.ts and the integration tests (so tests run the real thing). */
export async function createApp(config: AppConfig): Promise<NestExpressApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(config), { bufferLogs: true });
  app.useLogger(app.get(Logger));
  app.set("trust proxy", config.TRUST_PROXY_HOPS); // real client IPs for rate limiting behind proxies
  app.use(helmet());
  app.use(cookieParser());
  app.enableCors({
    origin: config.WEB_ORIGIN,
    credentials: true, // allow the refresh-token cookie
    allowedHeaders: ["Content-Type", "Authorization", "Idempotency-Key", "X-Request-Id"],
    exposedHeaders: ["X-Request-Id"],
  });
  app.setGlobalPrefix("api/v1");
  app.enableShutdownHooks(); // close DB/Redis cleanly on SIGTERM (zero-downtime deploys)
  return app;
}
