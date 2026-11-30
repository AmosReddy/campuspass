/**
 * The one place that knows how to build a database client.
 * Prisma 7 talks to Postgres through a "driver adapter" (here: node-postgres `pg`).
 */
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/prisma/client.js";

export * from "./generated/prisma/client.js";

export interface CreatePrismaClientOptions {
  connectionString: string;
  /** Max connections in this process's pool. Keep it modest: many API instances share one Postgres. */
  poolSize?: number;
  logQueries?: boolean;
}

export function createPrismaClient(opts: CreatePrismaClientOptions): PrismaClient {
  const adapter = new PrismaPg({ connectionString: opts.connectionString, max: opts.poolSize ?? 10 });
  return new PrismaClient({
    adapter,
    log: opts.logQueries ? ["query", "warn", "error"] : ["warn", "error"],
  });
}

/** Prisma error code for "unique constraint violated". */
export const PRISMA_UNIQUE_VIOLATION = "P2002";

export * from "./operations.js";
