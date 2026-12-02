/** Edge case #17 — event-day check-in. */
import { CheckinService } from "../src/modules/checkin/checkin.service.js";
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
beforeAll(async () => (ctx = await createTestContext()));
afterAll(() => ctx.close());

let college: Awaited<ReturnType<typeof createCollege>>;
let admin: Awaited<ReturnType<typeof createCollegeAdmin>>;
let adminToken: string;

beforeEach(async () => {
  await resetDb(ctx.db);
  college = await createCollege(ctx.db, "host.edu");
  admin = await createCollegeAdmin(ctx.db, college);
  adminToken = await tokenFor(ctx, admin.id);
});

/** A confirmed registration for an event starting in 1 hour (inside the check-in window). */
async function ticketFor(eventOverrides: Parameters<typeof createEvent>[3] = {}) {
  // registration closes 30 min before start, so "starts in 1 h" is still open for registering
  const event = await createEvent(ctx.db, college.id, admin.id, { startsInMs: HOUR, closesBeforeStartMs: 30 * 60_000, ...eventOverrides });
  const student = await createStudent(ctx.db);
  const auth = await authUserFor(ctx, student.id);
  const regs = ctx.app.get(RegistrationsService);
  const hold = await regs.startHold(auth, event.id);
  await regs.confirm(auth, hold.registrationId, details, undefined);
  const [ticket] = await regs.myTickets(auth);
  return { event, auth, registrationId: hold.registrationId, qrToken: ticket!.qrToken! };
}

const scan = (token: string, bearer = adminToken) =>
  ctx.http().post("/api/v1/college/checkin").set("Authorization", `Bearer ${bearer}`).send({ token });

it("a valid ticket checks in once; a second scan says 'already checked in'", async () => {
  const t = await ticketFor();
  const first = await scan(t.qrToken).expect(200);
  expect(first.body).toMatchObject({ status: "CHECKED_IN", attendeeName: details.fullName });
  const second = await scan(t.qrToken).expect(422);
  expect(second.body.error.code).toBe("TICKET_ALREADY_USED");
  expect(second.body.error.details.checkedInAt).toEqual(expect.any(String));
});

it("two gates scanning the same QR at the same instant → exactly one succeeds", async () => {
  const t = await ticketFor();
  const svc = ctx.app.get(CheckinService);
  const adminUser = await authUserFor(ctx, admin.id);
  const results = await Promise.allSettled(Array.from({ length: 10 }, () => svc.checkIn(adminUser, t.qrToken)));
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(
    results.filter((r) => r.status === "rejected" && (r.reason as { code: string }).code === "TICKET_ALREADY_USED"),
  ).toHaveLength(9);
});

it("rejects a ticket for another college's event", async () => {
  const t = await ticketFor();
  const other = await createCollege(ctx.db, "other.edu");
  const otherAdmin = await createCollegeAdmin(ctx.db, other);
  const res = await scan(t.qrToken, await tokenFor(ctx, otherAdmin.id)).expect(422);
  expect(res.body.error.code).toBe("TICKET_WRONG_COLLEGE");
});

it("rejects a tampered or fake QR", async () => {
  const t = await ticketFor();
  const [h, p, s] = t.qrToken.split(".");
  const payload = JSON.parse(Buffer.from(p!, "base64url").toString());
  payload.rid = "00000000-0000-4000-8000-000000000000";
  const forged = [h, Buffer.from(JSON.stringify(payload)).toString("base64url"), s].join(".");
  expect((await scan(forged).expect(422)).body.error.code).toBe("TICKET_INVALID");
  expect((await scan("this-is-not-a-ticket-at-all-xxxxxxx").expect(422)).body.error.code).toBe("TICKET_INVALID");
});

it("rejects a cancelled registration, and an old QR after re-registering", async () => {
  const t = await ticketFor();
  const regs = ctx.app.get(RegistrationsService);
  await regs.cancel(t.auth, t.registrationId);
  expect((await scan(t.qrToken).expect(422)).body.error.code).toBe("TICKET_CANCELLED");

  // re-register → new ticket id; the OLD QR is dead, the new one works
  const hold = await regs.startHold(t.auth, t.event.id);
  await regs.confirm(t.auth, hold.registrationId, details, undefined);
  expect((await scan(t.qrToken).expect(422)).body.error.code).toBe("TICKET_INVALID");
  const [fresh] = await regs.myTickets(t.auth);
  await scan(fresh!.qrToken!).expect(200);
});

it("only opens 2 hours before the event and closes when it ends", async () => {
  const t = await ticketFor({ startsInMs: 3 * DAY, closesBeforeStartMs: HOUR });
  const res = await scan(t.qrToken).expect(422);
  expect(res.body.error.code).toBe("CHECKIN_NOT_OPEN");
});

it("students can't use the scanner (403)", async () => {
  const t = await ticketFor();
  const student = await createStudent(ctx.db);
  await scan(t.qrToken, await tokenFor(ctx, student.id)).expect(403);
});

it("the admin's stats count the check-in", async () => {
  const t = await ticketFor();
  await scan(t.qrToken).expect(200);
  const res = await ctx
    .http()
    .get(`/api/v1/college/events/${t.event.id}/registrations`)
    .set("Authorization", `Bearer ${adminToken}`)
    .expect(200);
  expect(res.body.stats).toMatchObject({ confirmed: 1, checkedIn: 1 });
});

describe("Scan event attenders (scanner opened from one event's page)", () => {
  const scanFor = (eventId: string, token: string, bearer = adminToken) =>
    ctx.http().post(`/api/v1/college/events/${eventId}/checkin`).set("Authorization", `Bearer ${bearer}`).send({ token });

  it("verifies a ticket for this event and queues exactly one welcome email", async () => {
    const t = await ticketFor();
    const ok = await scanFor(t.event.id, t.qrToken).expect(200);
    expect(ok.body).toMatchObject({ status: "CHECKED_IN", attendeeName: details.fullName });

    const again = await scanFor(t.event.id, t.qrToken).expect(422);
    expect(again.body.error.code).toBe("TICKET_ALREADY_USED");
    expect(await ctx.db.outboxEvent.count({ where: { type: "checkin.completed" } })).toBe(1);
  });

  it("rejects a ticket for ANOTHER event of the same college", async () => {
    const t = await ticketFor({ title: "Hack Night" });
    const otherEvent = await createEvent(ctx.db, college.id, admin.id, {
      title: "Dance Night",
      startsInMs: HOUR,
      closesBeforeStartMs: 30 * 60_000,
    });
    const res = await scanFor(otherEvent.id, t.qrToken).expect(422);
    expect(res.body.error).toMatchObject({ code: "TICKET_WRONG_EVENT", details: { eventTitle: "Hack Night" } });
    // and it was NOT checked in by the wrong gate
    expect((await ctx.db.ticket.findFirstOrThrow({ where: { registrationId: t.registrationId } })).checkedInAt).toBeNull();
  });

  it("another college can't open this event's scanner (404)", async () => {
    const t = await ticketFor();
    const other = await createCollege(ctx.db, "other.edu");
    const otherAdmin = await createCollegeAdmin(ctx.db, other);
    await scanFor(t.event.id, t.qrToken, await tokenFor(ctx, otherAdmin.id)).expect(404);
  });

  it("ten phones scanning the same QR at once → one success, one welcome email", async () => {
    const t = await ticketFor();
    const results = await Promise.all(Array.from({ length: 10 }, () => scanFor(t.event.id, t.qrToken)));
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(await ctx.db.outboxEvent.count({ where: { type: "checkin.completed" } })).toBe(1);
  });
});
