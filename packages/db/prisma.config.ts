import path from "node:path";
import { config } from "dotenv";
import { defineConfig } from "prisma/config";

// All apps share the single .env at the repo root.
config({ path: path.resolve(import.meta.dirname, "../../.env"), quiet: true });

// `pnpm --filter @campuspass/db migrate:test` points migrations at the test database.
// In production (Neon) migrations use the DIRECT connection, the app uses the pooled one:
// connection poolers can't run some statements migrations need.
const url =
  process.env.DATABASE_URL_OVERRIDE === "test"
    ? process.env.TEST_DATABASE_URL
    : process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL;

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    url: url ?? "",
  },
});
