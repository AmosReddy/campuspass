import { Global, Inject, Injectable, Module, OnModuleDestroy } from "@nestjs/common";
import { pino, type Logger } from "pino";
import { createPrismaClient, type PrismaClient } from "@campuspass/db";
import { WORKER_CONFIG, type WorkerConfig } from "./config.js";

export const LOGGER = Symbol("LOGGER");

@Injectable()
export class Database implements OnModuleDestroy {
  readonly db: PrismaClient;
  constructor(@Inject(WORKER_CONFIG) config: WorkerConfig) {
    this.db = createPrismaClient({ connectionString: config.DATABASE_URL, poolSize: 5 });
  }
  async onModuleDestroy() {
    await this.db.$disconnect();
  }
}

@Global()
@Module({
  providers: [
    Database,
    {
      provide: LOGGER,
      inject: [WORKER_CONFIG],
      useFactory: (config: WorkerConfig): Logger =>
        pino({
          level: config.LOG_LEVEL,
          base: { service: "worker" },
          transport:
            config.NODE_ENV === "development" ? { target: "pino-pretty", options: { singleLine: true } } : undefined,
        }),
    },
  ],
  exports: [Database, LOGGER],
})
export class InfraModule {}
