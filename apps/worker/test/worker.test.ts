/**
 * Worker integration tests: real Postgres, real Redis (BullMQ) and a real SMTP server (Mailpit).
 */
import { randomUUID } from "node:crypto";
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import type { INestApplicationContext } from "@nestjs/common";
import type { Queue } from "bullmq";
import type { PrismaClient } from "@campuspass/db";
import { loadConfig } from "../src/config.js";
import { renderTicketEmail } from "../src/email/ticket-email.js";
import { TicketEmailService } from "../src/email/ticket-email.service.js";
import { WelcomeEmailService } from "../src/email/welcome-email.service.js";
import { Database } from "../src/infra.js";
import { OutboxRelayService } from "../src/jobs/outbox-relay.service.js";
import { TicketEmailResender } from "../src/jobs/ticket-email-resender.service.js";
import { EMAIL_QUEUE } from "../src/jobs/queues.js";
import { WorkerModule } from "../src/worker.module.js";

const MAILPIT = "http://localhost:8025/api/v1";

let app: INestApplicationContext;
let db: PrismaClient;
let emailQueue: Queue;

beforeAll(async () => {
  app = await NestFactory.createApplicationContext(WorkerModule.forRoot(loadConfig(), false), { logger: false });
  db = app.get(Database).db;
  emailQueue = app.get(EMAIL_QUEUE);
});
afterAll(async () => {
  await emailQueue.obliterate({ force: true });
  await app.close();
});
beforeEach(async () => {
  await db.$executeRawUnsafe(
    `TRUNCATE tickets, registrations, events, refresh_tokens, role_assignments, users, colleges, outbox_events, idempotency_keys, audit_logs CASCADE`,
  );
  await emailQueue.obliterate({ force: true });
});

/** A confirmed registration with its ticket and the outbox row the API would have written. */
async function confirmedRegistration(status: "CONFIRMED" | "CANCELLED" = "CONFIRMED") {
  const tag = randomUUID().slice(0, 8);
  const college = await db.college.create({
    data: { name: "Test College", address: "Road 1", city: "Chennai", emailDomain: `${tag}.edu` },
  });
  const admin = await db.user.create({ data: { name: "Admin", email: `admin@${tag}.edu`, passwordHash: "x" } });
  const student = await db.user.create({ data: { name: "Asha", email: `asha-${tag}@gmail.com`, passwordHash: "x" } });
  const start = new Date(Date.now() + 86_400_000);
  const event = await db.event.create({
    data: {
      collegeId: college.id,
      createdById: admin.id,
      title: `Hack Night <${tag}>`,
      description: "desc",
      category: "HACKATHON",
      venue: "Main Hall",
      startsAt: start,
      endsAt: new Date(start.getTime() + 3_600_000),
      registrationClosesAt: new Date(start.getTime() - 3_600_000),
      capacity: 10,
      reserved: 1,
      status: "PUBLISHED",
    },
  });
  const reg = await db.registration.create({
    data: { eventId: event.id, userId: student.id, status, fullName: "Asha Kumar", confirmedAt: new Date() },
  });
  await db.ticket.create({ data: { registrationId: reg.id, jti: randomUUID() } });
  await db.outboxEvent.create({ data: { type: "registration.confirmed", payload: { registrationId: reg.id } } });
  return { reg, student, event };
}

async function mailsTo(email: string): Promise<{ ID: string; Subject: string; Attachments: number }[]> {
  const res = await fetch(`${MAILPIT}/search?query=${encodeURIComponent(`to:"${email}"`)}`);
  return ((await res.json()) as { messages: { ID: string; Subject: string; Attachments: number }[] }).messages;
}

describe("outbox relay", () => {
  it("queues one email job per outbox row and marks rows processed", async () => {
    const { reg } = await confirmedRegistration();
    const relay = app.get(OutboxRelayService);
    expect(await relay.relayOnce()).toBe(1);
    expect(await relay.relayOnce()).toBe(0); // nothing left

    const row = await db.outboxEvent.findFirstOrThrow();
    expect(row.processedAt).not.toBeNull();
    const jobs = await emailQueue.getJobs(["waiting", "delayed", "prioritized"]);
    expect(jobs.map((j) => j.data)).toEqual([{ registrationId: reg.id }]);
  });

  it("re-relaying the same row doesn't create a duplicate job (idempotent jobId)", async () => {
    await confirmedRegistration();
    const relay = app.get(OutboxRelayService);
    await relay.relayOnce();
    await db.outboxEvent.updateMany({ data: { processedAt: null } }); // simulate a crash before marking
    await relay.relayOnce();
    expect(await emailQueue.getJobCounts("waiting", "delayed", "prioritized")).toMatchObject({ waiting: 1 });
  });
});

describe("ticket email", () => {
  it("sends the QR ticket to the student's registered email (Mailpit)", async () => {
    const { reg, student } = await confirmedRegistration();
    await expect(app.get(TicketEmailService).send(reg.id)).resolves.toBe("sent");

    let messages: Awaited<ReturnType<typeof mailsTo>> = [];
    for (let i = 0; i < 20 && messages.length === 0; i++) {
      messages = await mailsTo(student.email);
      if (!messages.length) await new Promise((r) => setTimeout(r, 100));
    }
    expect(messages).toHaveLength(1);
    expect(messages[0]!.Subject).toContain("Your ticket: Hack Night");
    // the QR image travels as an inline (cid:) image
    const full = await (await fetch(`${MAILPIT}/message/${messages[0]!.ID}`)).json() as { Inline: unknown[]; Attachments: unknown[] };
    expect([...full.Inline, ...full.Attachments]).toHaveLength(1);
    // recorded as sent, so the resend sweeper leaves it alone
    expect((await db.ticket.findUniqueOrThrow({ where: { registrationId: reg.id } })).emailedAt).not.toBeNull();
  });

  it("skips registrations that were cancelled before the job ran", async () => {
    const { reg } = await confirmedRegistration("CANCELLED");
    await expect(app.get(TicketEmailService).send(reg.id)).resolves.toBe("skipped");
  });
});

describe("resending ticket emails that never went out", () => {
  const later = () => new Date(Date.now() + 10 * 60_000); // past the 5-minute grace period

  it("re-queues a confirmed ticket with no email, exactly once even if the sweep runs again", async () => {
    const { reg } = await confirmedRegistration();
    const resender = app.get(TicketEmailResender);
    expect(await resender.requeueMissing(later())).toBe(1);
    expect(await resender.requeueMissing(later())).toBe(1); // still missing → found again…
    const jobs = await emailQueue.getJobs(["waiting", "delayed", "prioritized"]);
    expect(jobs.filter((j) => j.data.registrationId === reg.id)).toHaveLength(1); // …but queued once
  });

  it("leaves alone: tickets already emailed, too-recent tickets, cancelled ones, finished events", async () => {
    const resender = app.get(TicketEmailResender);
    const emailed = await confirmedRegistration();
    await db.ticket.update({ where: { registrationId: emailed.reg.id }, data: { emailedAt: new Date() } });
    await confirmedRegistration("CANCELLED");
    const ended = await confirmedRegistration();
    await db.event.update({
      where: { id: ended.event.id },
      data: { startsAt: new Date(Date.now() - 3 * 3_600_000), endsAt: new Date(Date.now() - 3_600_000), registrationClosesAt: new Date(Date.now() - 4 * 3_600_000) },
    });
    await confirmedRegistration(); // brand new — the normal path still has time
    expect(await resender.requeueMissing(new Date())).toBe(0);
  });
});

it("escapes event text in the email HTML (no HTML injection)", () => {
  const mail = renderTicketEmail({
    attendeeName: "<b>x</b>",
    eventTitle: `<script>alert("x")</script>`,
    collegeName: "C",
    venue: "V",
    startsAt: new Date("2026-12-05T04:30:00Z"),
    endsAt: new Date("2026-12-05T07:30:00Z"),
    ticketsUrl: "http://localhost:3000/my-tickets",
    qrCid: "qr@x",
  });
  expect(mail.html).not.toContain("<script>");
  expect(mail.html).toContain("&lt;script&gt;");
  expect(mail.text).toContain("10:00 am – 1:00 pm IST");
});

describe("welcome email after check-in", () => {
  it("the relay queues it from a checkin.completed outbox row", async () => {
    const { reg } = await confirmedRegistration();
    await db.outboxEvent.deleteMany();
    await db.outboxEvent.create({ data: { type: "checkin.completed", payload: { registrationId: reg.id } } });
    expect(await app.get(OutboxRelayService).relayOnce()).toBe(1);
    const jobs = await emailQueue.getJobs(["waiting", "delayed", "prioritized"]);
    expect(jobs.map((j) => [j.name, j.data.registrationId])).toEqual([["send-welcome-email", reg.id]]);
  });

  it("sends 'Welcome to <event>!' to the student once they're checked in", async () => {
    const { reg, student } = await confirmedRegistration();
    const welcome = app.get(WelcomeEmailService);
    await expect(welcome.send(reg.id)).resolves.toBe("skipped"); // not scanned yet
    await db.ticket.update({ where: { registrationId: reg.id }, data: { checkedInAt: new Date() } });
    await expect(welcome.send(reg.id)).resolves.toBe("sent");

    let subjects: string[] = [];
    for (let i = 0; i < 20 && !subjects.some((s) => s.startsWith("Welcome to")); i++) {
      subjects = (await mailsTo(student.email)).map((m) => m.Subject);
      if (!subjects.length) await new Promise((r) => setTimeout(r, 100));
    }
    expect(subjects.some((s) => s.startsWith("Welcome to Hack Night"))).toBe(true);
  });
});
