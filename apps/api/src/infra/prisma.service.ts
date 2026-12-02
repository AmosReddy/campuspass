import { Global, Inject, Injectable, Module, OnModuleDestroy } from "@nestjs/common";
import { createPrismaClient, type PrismaClient, type Prisma } from "@campuspass/db";
import { APP_CONFIG, type AppConfig } from "../config/config.js";

/** A transaction handle. Modules accept one of these so several modules can work in ONE transaction. */
export type Tx = Prisma.TransactionClient;

/**
 * Wraps the Prisma client so Nest can inject it and close it on shutdown.
 * `db` is the client itself; services use `this.prisma.db.event.findMany(...)` etc.
 */
@Injectable()
export class PrismaService implements OnModuleDestroy {
  readonly db: PrismaClient;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.db = createPrismaClient({ connectionString: config.DATABASE_URL, poolSize: config.DATABASE_POOL_SIZE });
  }

  /** Run `fn` in a transaction (READ COMMITTED — our correctness comes from atomic conditional updates and row locks). */
  transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.db.$transaction(fn, { timeout: 15_000, maxWait: 10_000 });
  }

  async onModuleDestroy() {
    await this.db.$disconnect();
  }
}

@Global()
@Module({ providers: [PrismaService], exports: [PrismaService] })
export class PrismaModule {}
