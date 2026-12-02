/**
 * Test helpers: boot the REAL app against the test database, wipe tables, and create test data.
 * We never mock the database for registration/check-in logic — the whole point is to test what
 * Postgres actually does under concurrency.
 */
import { randomUUID } from "node:crypto";
import type { NestExpressApplication } from "@nestjs/platform-express";
import argon2 from "argon2";
import request from "supertest";
import type { PrismaClient } from "@campuspass/db";
import { createApp } from "../src/bootstrap.js";
import { loadConfig } from "../src/config/config.js";
import { PrismaService } from "../src/infra/prisma.service.js";
import { AccessTokenService } from "../src/modules/auth/access-token.service.js";
import { UsersService } from "../src/modules/users/users.service.js";
import type { AuthUser } from "../src/common/auth/auth-user.js";

export const PASSWORD = "Password123";
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export interface TestContext {
  app: NestExpressApplication;
  db: PrismaClient;
  http: () => ReturnType<typeof request>;
  close: () => Promise<void>;
}

export async function createTestContext(): Promise<TestContext> {
  const app = await createApp(loadConfig());
  await app.init();
  const db = app.get(PrismaService).db;
  return {
    app,
    db,
    http: () => request(app.getHttpServer()),
    close: () => app.close(),
  };
}

/** Wipe every table (fast) so each test starts from a clean, known state. */
export async function resetDb(db: PrismaClient) {
  await db.$executeRawUnsafe(`
    TRUNCATE tickets, registrations, events, refresh_tokens, role_assignments, users, colleges,
             outbox_events, idempotency_keys, audit_logs RESTART IDENTITY CASCADE`);
}

let passwordHash: Promise<string> | undefined;
const hashed = () => (passwordHash ??= argon2.hash(PASSWORD, { type: argon2.argon2id }));

export async function createCollege(db: PrismaClient, domain = `c${randomUUID().slice(0, 8)}.edu`) {
  return db.college.create({
    data: { name: `College ${domain}`, address: "1 Campus Road", city: "Chennai", emailDomain: domain, status: "ACTIVE" },
  });
}

export async function createStudent(db: PrismaClient, email = `s-${randomUUID().slice(0, 8)}@gmail.com`, collegeId: string | null = null) {
  return db.user.create({
    data: {
      name: "Test Student",
      email,
      passwordHash: await hashed(),
      collegeId,
      roleAssignments: { create: { role: "STUDENT" } },
    },
  });
}

export async function createCollegeAdmin(db: PrismaClient, college: { id: string; emailDomain: string }) {
  return db.user.create({
    data: {
      name: "College Admin",
      email: `admin-${randomUUID().slice(0, 6)}@${college.emailDomain}`,
      passwordHash: await hashed(),
      collegeId: college.id,
      roleAssignments: { create: { role: "COLLEGE_ADMIN", collegeId: college.id } },
    },
  });
}

/** Creates an event directly in the DB (lets tests use any dates, e.g. "starting in 1 hour"). */
export async function createEvent(
  db: PrismaClient,
  collegeId: string,
  createdById: string,
  overrides: Partial<{
    capacity: number;
    visibility: "OPEN" | "COLLEGE_ONLY";
    status: "DRAFT" | "PUBLISHED" | "CANCELLED";
    startsInMs: number;
    durationMs: number;
    closesBeforeStartMs: number;
    title: string;
    tags: string[];
  }> = {},
) {
  const startsAt = new Date(Date.now() + (overrides.startsInMs ?? 7 * DAY));
  return db.event.create({
    data: {
      collegeId,
      createdById,
      title: overrides.title ?? "Test Event",
      description: "A test event description",
      category: "WORKSHOP",
      tags: overrides.tags ?? [],
      venue: "Main Hall",
      startsAt,
      endsAt: new Date(startsAt.getTime() + (overrides.durationMs ?? 3 * HOUR)),
      registrationClosesAt: new Date(startsAt.getTime() - (overrides.closesBeforeStartMs ?? HOUR)),
      capacity: overrides.capacity ?? 10,
      visibility: overrides.visibility ?? "OPEN",
      status: overrides.status ?? "PUBLISHED",
    },
  });
}

/** The identity the API builds for a user — for calling services directly in concurrency tests. */
export function authUserFor(ctx: TestContext, userId: string): Promise<AuthUser> {
  return ctx.app.get(UsersService).toAuthUser(userId);
}

/** A valid access token for a user (skips the login endpoint to keep tests fast). */
export async function tokenFor(ctx: TestContext, userId: string): Promise<string> {
  return ctx.app.get(AccessTokenService).sign(await authUserFor(ctx, userId));
}

export const details = { fullName: "Asha Kumar", collegeName: "Vellore Institute of Technology", phone: "+919876543210" };
export { DAY, HOUR };
