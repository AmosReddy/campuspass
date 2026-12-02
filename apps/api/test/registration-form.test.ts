/** v1 Phase 4 — the registration form (name, college, phone; email = account email). */
import { RegistrationsService } from "../src/modules/registrations/registrations.service.js";
import {
  authUserFor,
  createCollege,
  createCollegeAdmin,
  createEvent,
  createStudent,
  createTestContext,
  resetDb,
  tokenFor,
  type TestContext,
} from "./helpers.js";

let ctx: TestContext;
beforeAll(async () => (ctx = await createTestContext()));
afterAll(() => ctx.close());
beforeEach(() => resetDb(ctx.db));

async function setup() {
  const college = await createCollege(ctx.db, "host.edu");
  const admin = await createCollegeAdmin(ctx.db, college);
  const event = await createEvent(ctx.db, college.id, admin.id, { capacity: 5 });
  const student = await createStudent(ctx.db, "kavya@gmail.com");
  const token = await tokenFor(ctx, student.id);
  const hold = (
    await ctx.http().post(`/api/v1/events/${event.id}/holds`).set("Authorization", `Bearer ${token}`).expect(201)
  ).body as { registrationId: string };
  return { college, admin, event, student, token, hold };
}

it("stores name, typed college and a normalised phone; ignores any email sent in the form", async () => {
  const { admin, event, token, hold } = await setup();
  await ctx
    .http()
    .post(`/api/v1/holds/${hold.registrationId}/confirm`)
    .set("Authorization", `Bearer ${token}`)
    .send({ fullName: "Kavya Nair", collegeName: "Government Arts College", phone: "98765 43210", email: "attacker@evil.com" })
    .expect(200);

  const res = await ctx
    .http()
    .get(`/api/v1/college/events/${event.id}/registrations`)
    .set("Authorization", `Bearer ${await tokenFor(ctx, admin.id)}`)
    .expect(200);
  expect(res.body.items[0]).toMatchObject({
    fullName: "Kavya Nair",
    collegeName: "Government Arts College",
    phone: "+919876543210",
    email: "kavya@gmail.com", // the account's email — where the QR goes
  });
});

it("rejects a bad phone number with a clear field error", async () => {
  const { token, hold } = await setup();
  const res = await ctx
    .http()
    .post(`/api/v1/holds/${hold.registrationId}/confirm`)
    .set("Authorization", `Bearer ${token}`)
    .send({ fullName: "Kavya Nair", collegeName: "GAC", phone: "12345" })
    .expect(400);
  expect(res.body.error.details.fieldErrors).toEqual([
    { path: "phone", message: "Enter a 10-digit mobile number (or +country code)" },
  ]);
});

it("a re-issued ticket (cancel → register again) needs its email sent again", async () => {
  const { student, event, hold } = await setup();
  const regs = ctx.app.get(RegistrationsService);
  const auth = await authUserFor(ctx, student.id);
  const form = { fullName: "Kavya Nair", collegeName: "GAC", phone: "+919876543210" };
  await regs.confirm(auth, hold.registrationId, form, undefined);
  await ctx.db.ticket.update({ where: { registrationId: hold.registrationId }, data: { emailedAt: new Date() } });

  await regs.cancel(auth, hold.registrationId);
  const again = await regs.startHold(auth, event.id);
  await regs.confirm(auth, again.registrationId, form, undefined);
  const ticket = await ctx.db.ticket.findUniqueOrThrow({ where: { registrationId: hold.registrationId } });
  expect(ticket.emailedAt).toBeNull();
});
