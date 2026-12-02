/**
 * Runs before every test file. Points the app at the separate TEST database and quiets logs.
 * (dotenv never overrides variables that are already set, so these win over .env.)
 */
import path from "node:path";
import { config } from "dotenv";

config({ path: path.resolve(import.meta.dirname, "../../../.env"), quiet: true });

if (!process.env.TEST_DATABASE_URL) throw new Error("TEST_DATABASE_URL must be set for tests");
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.NODE_ENV = "test";
process.env.LOG_LEVEL = "silent";
process.env.RATE_LIMIT_ENABLED = "false";
// Enough connections for the concurrency tests to really run in parallel.
process.env.DATABASE_POOL_SIZE = "20";
