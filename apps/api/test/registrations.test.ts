/**
 * Capacity & registration edge cases — numbers refer to the table in docs/plans/2026-11-30-prototype-plan.md.
 * All of these run against a real Postgres database.
 */
import { expireDueHolds } from "@campuspass/db";
import { RegistrationsService } from "../src/modules/registrations/registrations.service.js";
import {
  authUserFor,
  createCollege,
  createCollegeAdmin,
  createEvent,
  createStudent,
  createTestContext,
  DAY,
  details,
  HOUR,
  resetDb,
  tokenFor,
  type TestContext,
} from "./helpers.js";

let ctx: TestContext;
let service: RegistrationsService;
let college: Awaited<ReturnType<typeof createCollege>>;
let admin: Awaited<ReturnType<typeof createCollegeAdmin>>;

beforeAll(async () => {
  ctx = await createTestContext();
  service = ctx.app.get(RegistrationsService);
});
afterAll(() => ctx.close());

beforeEach(async () => {
  await resetDb(ctx.db);
  college = await createCollege(ctx.db, "host.edu");
  admin = await createCollegeAdmin(ctx.db, college);
});

const reserved = async (eventId: string) =>
  (await ctx.db.event.findUniqueOrThrow({ where: { id: eventId } })).reserved;
const countByStatus = async (eventId: string, status: string) =>
  ctx.db.registration.count({ where: { eventId, status: status as never } });

async function newStudent() {
  const s = await createStudent(ctx.db);
  return { user: s, auth: await authUserFor(ctx, s.id), token: await tokenFor(ctx, s.id) };
}

describe("holds", () => {
  it("#3 holding a seat takes it for 10 minutes", async () => {
    const event = await createEvent(ctx.db, college.id, admin.id, { capacity: 5 });
    const s = await newStudent();
    const res = await ctx.http().post(`/api/v1/events/${event.id}/holds`).set("Authorization", `Bearer ${s.token}`).expect(201);
    expect(res.body.status).toBe("HELD");
    const minutes = (Date.parse(res.body.holdExpiresAt) - Date.now()) / 60_000;
    expect(minutes).toBeGreaterThan(9.9);
    expect(minutes).toBeLessThanOrEqual(10);
    expect(await reserved(event.id)).toBe(1);
  });

  it("#1 a full event rejects new holds with EVENT_FULL", async () => {
    const event = await createEvent(ctx.db, college.id, admin.id, { capacity: 1 });
    const a = await newStudent();
    const b = await newStudent();
    await service.startHold(a.auth, event.id);
    const res = await ctx.http().post(`/api/v1/events/${event.id}/holds`).set("Authorization", `Bearer ${b.token}`).expect(409);
    expect(res.body.error.code).toBe("EVENT_FULL");
    expect(await reserved(event.id)).toBe(1);
  });

  it("#2 500 students racing for 50 seats → exactly 50 get one (no overselling)", async () => {
    const event = await createEvent(ctx.db, college.id, admin.id, { capacity: 50 });
    const students = await Promise.all(Array.from({ length: 500 }, () => newStudent()));

    const results = await Promise.allSettled(students.map((s) => service.startHold(s.auth, event.id)));

    const ok = results.filter((r) => r.status === "fulfilled");
    const full = results.filter(
      (r) => r.status === "rejected" && (r.reason as { code?: string }).code === "EVENT_FULL",
    );
    expect(ok).toHaveLength(50);
    expect(full).toHaveLength(450); // every other attempt failed cleanly — no unexpected errors
    expect(await reserved(event.id)).toBe(50);
    expect(await countByStatus(event.id, "HELD")).toBe(50);
  }, 120_000);

  it("#6 clicking Register twice (or in two tabs) returns the same hold — no second seat, timer not reset", async () => {
    const event = await createEvent(ctx.db, college.id, admin.id, { capacity: 5 });
    const s = await newStudent();
    const first = await service.startHold(s.auth, event.id);
    await new Promise((r) => setTimeout(r, 20));
    const second = await service.startHold(s.auth, event.id);
    expect(second.registrationId).toBe(first.registrationId);
    expect(second.holdExpiresAt).toBe(first.holdExpiresAt);
    expect(await reserved(event.id)).toBe(1);
  });

  it("#6/#7 twenty parallel first clicks from ONE student still take only one seat", async () => {
    const event = await createEvent(ctx.db, college.id, admin.id, { capacity: 5 });
    const s = await newStudent();
    const results = await Promise.all(Array.from({ length: 20 }, () => service.startHold(s.auth, event.id)));
    expect(new Set(results.map((r) => r.registrationId)).size).toBe(1);
    expect(await reserved(event.id)).toBe(1);
    expect(await ctx.db.registration.count({ where: { eventId: event.id } })).toBe(1);
  });

  it("#5 releasing a hold gives the seat back immediately", async () => {
    const event = await createEvent(ctx.db, college.id, admin.id, { capacity: 1 });
    const s = await newStudent();
    const hold = await service.startHold(s.auth, event.id);
    await ctx.http().delete(`/api/v1/holds/${hold.registrationId}`).set("Authorization", `Bearer ${s.token}`).expect(204);
    expect(await reserved(event.id)).toBe(0);
    // releasing twice is harmless
    await service.releaseHold(s.auth, hold.registrationId);
    expect(await reserved(event.id)).toBe(0);
    // and someone else can now take the seat
    const other = await newStudent();
    await expect(service.startHold(other.auth, event.id)).resolves.toMatchObject({ status: "HELD" });
  });

  it("#4 expired holds return their seats (worker sweeper), and only once", async () => {
    const event = await createEvent(ctx.db, college.id, admin.id, { capacity: 2 });
    const a = await newStudent();
    const b = await newStudent();
    await service.startHold(a.auth, event.id);
    await service.startHold(b.auth, event.id);
    expect(await reserved(event.id)).toBe(2);

    const later = new Date(Date.now() + 11 * 60_000);
    expect(await expireDueHolds(ctx.db, { now: later })).toBe(2);
    expect(await reserved(event.id)).toBe(0);
    expect(await countByStatus(event.id, "EXPIRED")).toBe(2);
    // running the sweeper again changes nothing
    expect(await expireDueHolds(ctx.db, { now: later })).toBe(0);
    expect(await reserved(event.id)).toBe(0);
  });

  it("#4 holds that still have time left are not expired", async () => {
    const event = await createEvent(ctx.db, college.id, admin.id, { capacity: 2 });
    const a = await newStudent();
    await service.startHold(a.auth, event.id);
    expect(await expireDueHolds(ctx.db, { now: new Date(Date.now() + 5 * 60_000) })).toBe(0);
    expect(await reserved(event.id)).toBe(1);
  });

  it("an expired hold frees the seat for the next student; the first student can hold again later", async () => {
    const event = await createEvent(ctx.db, college.id, admin.id, { capacity: 1 });
    const a = await newStudent();
    const b = await newStudent();
    await service.startHold(a.auth, event.id);
    await expireDueHolds(ctx.db, { now: new Date(Date.now() + 11 * 60_000) });
    await expect(service.startHold(b.auth, event.id)).resolves.toMatchObject({ status: "HELD" });
    await expect(service.startHold(a.auth, event.id)).rejects.toMatchObject({ code: "EVENT_FULL" });
  });
});

describe("confirming", () => {
  it("confirms a held seat and issues a ticket + outbox email event", async () => {
    const event = await createEvent(ctx.db, college.id, admin.id, { capacity: 5 });
    const s = await newStudent();
    const hold = await service.startHold(s.auth, event.id);
    const res = await ctx
      .http()
      .post(`/api/v1/holds/${hold.registrationId}/confirm`)
      .set("Authorization", `Bearer ${s.token}`)
      .send(details)
      .expect(200);
    expect(res.body).toMatchObject({ id: hold.registrationId, status: "CONFIRMED" });
    expect(await reserved(event.id)).toBe(1); // still exactly one seat
    expect(await ctx.db.ticket.count({ where: { registrationId: hold.registrationId } })).toBe(1);
    expect(await ctx.db.outboxEvent.count({ where: { type: "registration.confirmed" } })).toBe(1);
  });

  it("rejects invalid form details", async () => {
    const event = await createEvent(ctx.db, college.id, admin.id);
    const s = await newStudent();
    const hold = await service.startHold(s.auth, event.id);
    const res = await ctx
      .http()
      .post(`/api/v1/holds/${hold.registrationId}/confirm`)
      .set("Authorization", `Bearer ${s.token}`)
      .send({ ...details, phone: "abc", collegeName: "" })
      .expect(400);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
    expect(res.body.error.details.fieldErrors.map((f: { path: string }) => f.path)).toEqual(
      expect.arrayContaining(["phone", "collegeName"]),
    );
  });

  it("#7 a confirmed student can't hold a second seat", async () => {
    const event = await createEvent(ctx.db, college.id, admin.id, { capacity: 5 });
    const s = await newStudent();
    const hold = await service.startHold(s.auth, event.id);
    await service.confirm(s.auth, hold.registrationId, details, undefined);
    await expect(service.startHold(s.auth, event.id)).rejects.toMatchObject({ code: "ALREADY_REGISTERED" });
    expect(await reserved(event.id)).toBe(1);
  });

  it("#10 double-submit with the same Idempotency-Key → one registration, same answer", async () => {
    const event = await createEvent(ctx.db, college.id, admin.id, { capacity: 5 });
    const s = await newStudent();
    const hold = await service.startHold(s.auth, event.id);
    const send = () =>
      ctx
        .http()
        .post(`/api/v1/holds/${hold.registrationId}/confirm`)
        .set("Authorization", `Bearer ${s.token}`)
        .set("Idempotency-Key", "key-abc-123456")
        .send(details);
    const [r1, r2, r3] = await Promise.all([send(), send(), send()]);
    for (const r of [r1, r2, r3]) expect(r.body).toMatchObject({ status: "CONFIRMED", id: hold.registrationId });
    expect(await reserved(event.id)).toBe(1);
    expect(await ctx.db.outboxEvent.count()).toBe(1); // only ONE ticket email
  });

  it("#10 reusing an Idempotency-Key for different data is rejected", async () => {
    const event = await createEvent(ctx.db, college.id, admin.id, { capacity: 5 });
    const s = await newStudent();
    const hold = await service.startHold(s.auth, event.id);
    await service.confirm(s.auth, hold.registrationId, details, "key-reuse-0001");
    await expect(
      service.confirm(s.auth, hold.registrationId, { ...details, fullName: "Someone Else" }, "key-reuse-0001"),
    ).rejects.toMatchObject({ code: "IDEMPOTENCY_KEY_REUSED" });
  });

  it("#8 submit after the hold expired: confirmed if a seat is still free", async () => {
    const event = await createEvent(ctx.db, college.id, admin.id, { capacity: 2 });
    const s = await newStudent();
    const hold = await service.startHold(s.auth, event.id);
    await expireDueHolds(ctx.db, { now: new Date(Date.now() + 11 * 60_000) });
    expect(await reserved(event.id)).toBe(0);
    await expect(service.confirm(s.auth, hold.registrationId, details, undefined)).resolves.toMatchObject({
      status: "CONFIRMED",
    });
    expect(await reserved(event.id)).toBe(1);
  });

  it("#8 submit after the hold expired and someone took the seat → HOLD_EXPIRED", async () => {
    const event = await createEvent(ctx.db, college.id, admin.id, { capacity: 1 });
    const slow = await newStudent();
    const fast = await newStudent();
    const hold = await service.startHold(slow.auth, event.id);
    await expireDueHolds(ctx.db, { now: new Date(Date.now() + 11 * 60_000) });
    await service.startHold(fast.auth, event.id);
    await expect(service.confirm(slow.auth, hold.registrationId, details, undefined)).rejects.toMatchObject({
      code: "HOLD_EXPIRED",
    });
    expect(await reserved(event.id)).toBe(1);
  });

  it("#9 expiry job and confirm at the same instant → seat counted exactly once", async () => {
    for (let round = 0; round < 15; round++) {
      await resetDb(ctx.db);
      const c = await createCollege(ctx.db, `race${round}.edu`);
      const a = await createCollegeAdmin(ctx.db, c);
      const event = await createEvent(ctx.db, c.id, a.id, { capacity: 3 });
      const s = await newStudent();
      const hold = await service.startHold(s.auth, event.id);
      // make the hold due right now, then race the sweeper against the submit
      await ctx.db.registration.update({ where: { id: hold.registrationId }, data: { holdExpiresAt: new Date(Date.now() - 1) } });
      await Promise.allSettled([
        expireDueHolds(ctx.db, { registrationId: hold.registrationId }),
        service.confirm(s.auth, hold.registrationId, details, undefined),
      ]);
      const reg = await ctx.db.registration.findUniqueOrThrow({ where: { id: hold.registrationId } });
      // Whatever order they ran in: confirmed ⇒ exactly 1 seat; expired ⇒ 0 seats.
      expect(reg.status).toBe("CONFIRMED"); // confirm re-takes a free seat even if expiry won
      expect(await reserved(event.id)).toBe(1);
    }
  }, 60_000);

  it("can't confirm someone else's hold (404, no information leak)", async () => {
    const event = await createEvent(ctx.db, college.id, admin.id);
    const owner = await newStudent();
    const thief = await newStudent();
    const hold = await service.startHold(owner.auth, event.id);
    await expect(service.confirm(thief.auth, hold.registrationId, details, undefined)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });
});

describe("registration window & permissions", () => {
  it("#11 drafts are not found; cancelled and closed events reject with REGISTRATION_CLOSED", async () => {
    const s = await newStudent();
    const draft = await createEvent(ctx.db, college.id, admin.id, { status: "DRAFT" });
    const cancelled = await createEvent(ctx.db, college.id, admin.id, { status: "CANCELLED" });
    const closed = await createEvent(ctx.db, college.id, admin.id, { startsInMs: 30 * 60_000, closesBeforeStartMs: HOUR });
    await expect(service.startHold(s.auth, draft.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(service.startHold(s.auth, cancelled.id)).rejects.toMatchObject({ code: "REGISTRATION_CLOSED" });
    await expect(service.startHold(s.auth, closed.id)).rejects.toMatchObject({ code: "REGISTRATION_CLOSED" });
    expect(await ctx.db.event.aggregate({ _sum: { reserved: true } })).toMatchObject({ _sum: { reserved: 0 } });
  });

  it("#12 college-only: outsiders get 404 at hold AND confirm; members can register", async () => {
    const event = await createEvent(ctx.db, college.id, admin.id, { visibility: "COLLEGE_ONLY" });
    const outsider = await newStudent();
    const memberUser = await createStudent(ctx.db, "member@host.edu", college.id);
    const member = await authUserFor(ctx, memberUser.id);
    expect(member.memberCollegeId).toBe(college.id);

    await expect(service.startHold(outsider.auth, event.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    const hold = await service.startHold(member, event.id);
    // even with a stolen/guessed registration id, an outsider can't confirm it
    await expect(service.confirm(outsider.auth, hold.registrationId, details, undefined)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(service.confirm(member, hold.registrationId, details, undefined)).resolves.toMatchObject({
      status: "CONFIRMED",
    });
  });

  it("#12 a student who only CLAIMS a college (personal email) is not a member", async () => {
    const event = await createEvent(ctx.db, college.id, admin.id, { visibility: "COLLEGE_ONLY" });
    const claimer = await createStudent(ctx.db, "claims-host@gmail.com", college.id);
    await expect(service.startHold(await authUserFor(ctx, claimer.id), event.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("#13 a college admin account can't register (403)", async () => {
    const event = await createEvent(ctx.db, college.id, admin.id);
    const res = await ctx
      .http()
      .post(`/api/v1/events/${event.id}/holds`)
      .set("Authorization", `Bearer ${await tokenFor(ctx, admin.id)}`)
      .expect(403);
    expect(res.body.error.code).toBe("FORBIDDEN");
  });

  it("requires login to register (401)", async () => {
    const event = await createEvent(ctx.db, college.id, admin.id);
    await ctx.http().post(`/api/v1/events/${event.id}/holds`).expect(401);
  });
});

describe("cancelling", () => {
  it("#15 cancelling frees the seat; the student can register again later", async () => {
    const event = await createEvent(ctx.db, college.id, admin.id, { capacity: 1 });
    const s = await newStudent();
    const hold = await service.startHold(s.auth, event.id);
    await service.confirm(s.auth, hold.registrationId, details, undefined);
    const firstTicket = await ctx.db.ticket.findUniqueOrThrow({ where: { registrationId: hold.registrationId } });

    await ctx.http().post(`/api/v1/registrations/${hold.registrationId}/cancel`).set("Authorization", `Bearer ${s.token}`).expect(200);
    expect(await reserved(event.id)).toBe(0);

    const again = await service.startHold(s.auth, event.id);
    expect(again.registrationId).toBe(hold.registrationId); // same row re-used
    await service.confirm(s.auth, again.registrationId, details, undefined);
    const secondTicket = await ctx.db.ticket.findUniqueOrThrow({ where: { registrationId: hold.registrationId } });
    expect(secondTicket.jti).not.toBe(firstTicket.jti); // the old QR code is now dead
    expect(await reserved(event.id)).toBe(1);
  });

  it("can't cancel after the event started", async () => {
    const event = await createEvent(ctx.db, college.id, admin.id, { capacity: 3 });
    const s = await newStudent();
    const hold = await service.startHold(s.auth, event.id);
    await service.confirm(s.auth, hold.registrationId, details, undefined);
    await expect(service.cancel(s.auth, hold.registrationId, new Date(Date.now() + 8 * DAY))).rejects.toMatchObject({
      code: "CONFLICT",
    });
  });
});

describe("reads", () => {
  it("my-registration and my tickets reflect the current state", async () => {
    const event = await createEvent(ctx.db, college.id, admin.id);
    const s = await newStudent();
    const none = await ctx.http().get(`/api/v1/events/${event.id}/my-registration`).set("Authorization", `Bearer ${s.token}`).expect(200);
    expect(none.body.registration).toBeNull();

    const hold = await service.startHold(s.auth, event.id);
    await service.confirm(s.auth, hold.registrationId, details, undefined);
    const tickets = await ctx.http().get("/api/v1/me/tickets").set("Authorization", `Bearer ${s.token}`).expect(200);
    expect(tickets.body.items).toHaveLength(1);
    expect(tickets.body.items[0].qrImage).toMatch(/^data:image\/png;base64,/);
    expect(tickets.body.items[0].attendee.fullName).toBe(details.fullName);
  });

  it("only the host college admin can see registrants", async () => {
    const event = await createEvent(ctx.db, college.id, admin.id);
    const s = await newStudent();
    const hold = await service.startHold(s.auth, event.id);
    await service.confirm(s.auth, hold.registrationId, details, undefined);

    const res = await ctx
      .http()
      .get(`/api/v1/college/events/${event.id}/registrations`)
      .set("Authorization", `Bearer ${await tokenFor(ctx, admin.id)}`)
      .expect(200);
    expect(res.body.stats).toEqual({ confirmed: 1, held: 0, checkedIn: 0, cancelled: 0 });
    expect(res.body.items[0]).toMatchObject({ fullName: details.fullName, phone: details.phone });

    const other = await createCollege(ctx.db, "other.edu");
    const otherAdmin = await createCollegeAdmin(ctx.db, other);
    await ctx
      .http()
      .get(`/api/v1/college/events/${event.id}/registrations`)
      .set("Authorization", `Bearer ${await tokenFor(ctx, otherAdmin.id)}`)
      .expect(404);
    await ctx.http().get(`/api/v1/college/events/${event.id}/registrations`).set("Authorization", `Bearer ${s.token}`).expect(403);
  });
});

it("#19 the database itself refuses reserved > capacity (last line of defence)", async () => {
  const event = await createEvent(ctx.db, college.id, admin.id, { capacity: 1 });
  await expect(ctx.db.event.update({ where: { id: event.id }, data: { reserved: 2 } })).rejects.toThrow();
  await expect(ctx.db.event.update({ where: { id: event.id }, data: { reserved: -1 } })).rejects.toThrow();
});
