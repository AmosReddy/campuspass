import path from "node:path";
import { config as loadDotenv } from "dotenv";
import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  DATABASE_URL: z.string().startsWith("postgres"),
  REDIS_URL: z.string().startsWith("redis"),
  TICKET_SIGNING_SECRET: z.string().min(32),
  WEB_ORIGIN: z.url(),
  SMTP_HOST: z.string().min(1),
  SMTP_PORT: z.coerce.number().int().positive(),
  SMTP_USER: z.string().optional().default(""),
  SMTP_PASS: z.string().optional().default(""),
  MAIL_FROM: z.string().min(3),
  OUTBOX_POLL_MS: z.coerce.number().int().positive().default(1000),
  HOLD_SWEEP_EVERY_MS: z.coerce.number().int().positive().default(60_000),
  /** How often to look for ticket emails that never went out, and how old they must be first. */
  TICKET_EMAIL_RESEND_EVERY_MS: z.coerce.number().int().positive().default(5 * 60_000),
  TICKET_EMAIL_RESEND_AFTER_MS: z.coerce.number().int().positive().default(5 * 60_000),
});

export type WorkerConfig = z.output<typeof envSchema>;
export const WORKER_CONFIG = Symbol("WORKER_CONFIG");

export function loadConfig(env: NodeJS.ProcessEnv = process.env): WorkerConfig {
  loadDotenv({ path: path.resolve(import.meta.dirname, "../../../.env"), quiet: true });
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid environment configuration:\n${problems}`);
  }
  return parsed.data;
}

export function redisConnection(url: string) {
  const u = new URL(url);
  return {
    host: u.hostname,
    port: Number(u.port || 6379),
    username: u.username || undefined,
    password: u.password || undefined,
    tls: u.protocol === "rediss:" ? {} : undefined,
    // BullMQ workers must wait forever for blocking commands
    maxRetriesPerRequest: null,
  };
}
