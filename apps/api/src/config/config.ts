/**
 * Configuration comes ONLY from environment variables (12-factor), validated once at startup.
 * If something is missing or wrong the API refuses to start with a clear message ("fail fast").
 */
import path from "node:path";
import { config as loadDotenv } from "dotenv";
import { z } from "zod";

const bool = z
  .enum(["true", "false", "1", "0"])
  .default("false")
  .transform((v) => v === "true" || v === "1");

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  API_PORT: z.coerce.number().int().positive().default(4000),
  WEB_ORIGIN: z.url(),
  DATABASE_URL: z.string().startsWith("postgres"),
  DATABASE_POOL_SIZE: z.coerce.number().int().positive().default(10),
  REDIS_URL: z.string().startsWith("redis"),
  JWT_ACCESS_SECRET: z.string().min(32, "JWT_ACCESS_SECRET must be at least 32 characters"),
  JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().positive().default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),
  TICKET_SIGNING_SECRET: z.string().min(32, "TICKET_SIGNING_SECRET must be at least 32 characters"),
  COLLEGE_VERIFICATION_ENABLED: bool,
  /**
   * How many proxies sit in front of the API (used to find the real client IP for rate limiting).
   * Local: 1 (the Next.js proxy). Production: 2 (Vercel → Render load balancer).
   */
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(1),
  RATE_LIMIT_ENABLED: z
    .enum(["true", "false", "1", "0"])
    .default("true")
    .transform((v) => v === "true" || v === "1"),
  S3_ENDPOINT: z.url(),
  S3_REGION: z.string().min(1),
  S3_ACCESS_KEY: z.string().min(1),
  S3_SECRET_KEY: z.string().min(1),
  S3_BUCKET: z.string().min(3),
  S3_PUBLIC_URL: z.url(),
});

export type AppConfig = z.output<typeof envSchema> & { isProduction: boolean };

/** DI token for the config object. */
export const APP_CONFIG = Symbol("APP_CONFIG");

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  // Local dev: read the shared .env at the repo root. Real environments set variables directly.
  loadDotenv({ path: path.resolve(import.meta.dirname, "../../../../.env"), quiet: true });
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid environment configuration:\n${problems}`);
  }
  if (parsed.data.NODE_ENV === "production" && parsed.data.JWT_ACCESS_SECRET.startsWith("dev-only")) {
    throw new Error("Refusing to start in production with the development JWT secret");
  }
  return { ...parsed.data, isProduction: parsed.data.NODE_ENV === "production" };
}
