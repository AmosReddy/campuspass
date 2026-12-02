import { randomUUID } from "node:crypto";
import { DynamicModule, Module } from "@nestjs/common";
import { APP_FILTER, APP_GUARD } from "@nestjs/core";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { LoggerModule } from "nestjs-pino";
import { AuthGuard } from "./common/auth/auth.guard.js";
import { AllExceptionsFilter } from "./common/errors/http-exception.filter.js";
import { APP_CONFIG, type AppConfig } from "./config/config.js";
import { IdempotencyModule } from "./infra/idempotency.service.js";
import { PrismaModule } from "./infra/prisma.service.js";
import { QueueModule } from "./infra/queues.js";
import type { Redis } from "ioredis";
import { REDIS, RedisModule } from "./infra/redis.js";
import { RedisThrottlerStorage } from "./infra/redis-throttler.storage.js";
import { StorageModule } from "./infra/storage.service.js";
import { AuditModule } from "./modules/audit/audit.service.js";
import { AuthModule } from "./modules/auth/auth.module.js";
import { CheckinModule } from "./modules/checkin/checkin.module.js";
import { CollegesModule } from "./modules/colleges/colleges.module.js";
import { EventsModule } from "./modules/events/events.module.js";
import { HealthModule } from "./modules/health/health.module.js";
import { OutboxModule } from "./modules/outbox/outbox.service.js";
import { RegistrationsModule } from "./modules/registrations/registrations.module.js";
import { UsersModule } from "./modules/users/users.module.js";

/** Config is provided globally under APP_CONFIG so every module can inject it. */
@Module({})
class ConfigModule {
  static forRoot(config: AppConfig): DynamicModule {
    return { module: ConfigModule, global: true, providers: [{ provide: APP_CONFIG, useValue: config }], exports: [APP_CONFIG] };
  }
}

@Module({})
export class AppModule {
  static forRoot(config: AppConfig): DynamicModule {
    return {
      module: AppModule,
      imports: [
        ConfigModule.forRoot(config),
        LoggerModule.forRoot({
          pinoHttp: {
            level: config.LOG_LEVEL,
            // Every request gets an id (or keeps the caller's X-Request-Id). It appears in every log
            // line and in error responses, so a user's "it failed" can be traced to exact logs.
            genReqId: (req, res) => {
              const incoming = req.headers["x-request-id"];
              const id = typeof incoming === "string" && /^[\w-]{1,64}$/.test(incoming) ? incoming : randomUUID();
              res.setHeader("x-request-id", id);
              return id;
            },
            redact: ["req.headers.authorization", "req.headers.cookie", 'res.headers["set-cookie"]'],
            transport: config.isProduction || config.NODE_ENV === "test" ? undefined : { target: "pino-pretty", options: { singleLine: true } },
            customProps: (req) => ({ clientIp: (req as { ip?: string }).ip }),
            autoLogging: { ignore: (req) => req.url?.startsWith("/api/v1/health") ?? false },
          },
        }),
        ThrottlerModule.forRootAsync({
          imports: [RedisModule],
          inject: [REDIS],
          useFactory: (redis: Redis) => ({
            throttlers: [{ name: "default", ttl: 60_000, limit: 120 }],
            storage: new RedisThrottlerStorage(redis),
            skipIf: () => !config.RATE_LIMIT_ENABLED,
          }),
        }),
        PrismaModule,
        RedisModule,
        QueueModule,
        StorageModule,
        IdempotencyModule,
        AuditModule,
        OutboxModule,
        HealthModule,
        AuthModule,
        UsersModule,
        CollegesModule,
        EventsModule,
        RegistrationsModule,
        CheckinModule,
      ],
      providers: [
        // Order matters: rate-limit first, then authenticate/authorize.
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_FILTER, useClass: AllExceptionsFilter },
      ],
    };
  }
}
