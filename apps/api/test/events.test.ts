import { RegistrationsService } from "../src/modules/registrations/registrations.service.js";
import {
  authUserFor,
  createCollege,
  createCollegeAdmin,
  createEvent,
  createStudent,
  createTestContext,
  DAY,
  HOUR,
  resetDb,
  tokenFor,
  type TestContext,
} from "./helpers.js";

let ctx: TestContext;
beforeAll(async () => (ctx = await createTestContext()));
afterAll(() => ctx.close());

let host: Awaited<ReturnType<typeof createCollege>>;
let hostAdmin: Awaited<ReturnType<typeof createCollegeAdmin>>;
let hostToken: string;

beforeEach(async () => {
  await resetDb(ctx.db);
  host = await createCollege(ctx.db, "host.edu");
  hostAdmin = await createCollegeAdmin(ctx.db, host);
  hostToken = await tokenFor(ctx, hostAdmin.id);
});

const iso = (msFromNow: number) => new Date(Date.now() + msFromNow).toISOString();
const newEventBody = () => ({
  title: "Robotics Workshop",
  description: "Build a line-following robot from scratch.",
  category: "WORKSHOP",
  tags: ["Robotics", "hardware"],
  venue: "Lab 3",
  startsAt: iso(5 * DAY),
  endsAt: iso(5 * DAY + 3 * HOUR),
  registrationClosesAt: iso(4 * DAY),
  capacity: 30,
  visibility: "OPEN",
});

describe("college admin manages events", () => {
  it("creates a draft, then publishes it", async () => {
    const created = await ctx.http().post("/api/v1/college/events").set("Authorization", `Bearer ${hostToken}`).send(newEventBody()).expect(201);
    expect(created.body).toMatchObject({ status: "DRAFT", capacity: 30, spotsLeft: 30, tags: ["robotics", "hardware"] });

    // drafts are invisible to the public
    await ctx.http().get(`/api/v1/events/${created.body.id}`).expect(404);

    const published = await ctx
      .http()
      .post(`/api/v1/college/events/${created.body.id}/publish`)
      .set("Authorization", `Bearer ${hostToken}`)
      .expect(200);
    expect(published.body.status).toBe("PUBLISHED");
    await ctx.http().get(`/api/v1/events/${created.body.id}`).expect(200);
  });

  it("validates times: end after start, close before start, start in the future", async () => {
    const bad = { ...newEventBody(), endsAt: iso(DAY), registrationClosesAt: iso(6 * DAY) };
    const res = await ctx.http().post("/api/v1/college/events").set("Authorization", `Bearer ${hostToken}`).send(bad).expect(400);
    expect(res.body.error.details.fieldErrors.map((f: { path: string }) => f.path)).toEqual(
      expect.arrayContaining(["endsAt", "registrationClosesAt"]),
    );
    const past = { ...newEventBody(), startsAt: iso(-DAY), endsAt: iso(-DAY + HOUR), registrationClosesAt: iso(-2 * DAY) };
    await ctx.http().post("/api/v1/college/events").set("Authorization", `Bearer ${hostToken}`).send(past).expect(400);
  });

  it("students can't create events (403); another college can't edit ours (404)", async () => {
    const student = await createStudent(ctx.db);
    await ctx.http().post("/api/v1/college/events").set("Authorization", `Bearer ${await tokenFor(ctx, student.id)}`).send(newEventBody()).expect(403);

    const event = await createEvent(ctx.db, host.id, hostAdmin.id);
    const other = await createCollege(ctx.db, "other.edu");
    const otherAdmin = await createCollegeAdmin(ctx.db, other);
    await ctx
      .http()
      .patch(`/api/v1/college/events/${event.id}`)
      .set("Authorization", `Bearer ${await tokenFor(ctx, otherAdmin.id)}`)
      .send({ title: "Hijacked" })
      .expect(404);
  });

  it("#14 capacity can't go below seats already taken", async () => {
    const event = await createEvent(ctx.db, host.id, hostAdmin.id, { capacity: 5 });
    const regs = ctx.app.get(RegistrationsService);
    for (let i = 0; i < 3; i++) {
      const s = await createStudent(ctx.db);
      await regs.startHold(await authUserFor(ctx, s.id), event.id);
    }
    const res = await ctx
      .http()
      .patch(`/api/v1/college/events/${event.id}`)
      .set("Authorization", `Bearer ${hostToken}`)
      .send({ capacity: 2 })
      .expect(409);
    expect(res.body.error).toMatchObject({ code: "CAPACITY_BELOW_RESERVED", details: { reserved: 3 } });

    await ctx.http().patch(`/api/v1/college/events/${event.id}`).set("Authorization", `Bearer ${hostToken}`).send({ capacity: 3 }).expect(200);
  });

  it("PATCH re-checks time rules against stored values", async () => {
    const event = await createEvent(ctx.db, host.id, hostAdmin.id);
    await ctx
      .http()
      .patch(`/api/v1/college/events/${event.id}`)
      .set("Authorization", `Bearer ${hostToken}`)
      .send({ endsAt: new Date(event.startsAt.getTime() - HOUR).toISOString() })
      .expect(400);
  });

  it("uploads a real image as the poster and rejects non-images", async () => {
    const event = await createEvent(ctx.db, host.id, hostAdmin.id);
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);
    const ok = await ctx
      .http()
      .post(`/api/v1/college/events/${event.id}/poster`)
      .set("Authorization", `Bearer ${hostToken}`)
      .attach("poster", png, { filename: "poster.png", contentType: "image/png" })
      .expect(200);
    expect(ok.body.posterUrl).toMatch(/\/events\/.+\.png$/);

    const fake = Buffer.from("<html><script>alert(1)</script></html>");
    await ctx
      .http()
      .post(`/api/v1/college/events/${event.id}/poster`)
      .set("Authorization", `Bearer ${hostToken}`)
      .attach("poster", fake, { filename: "poster.png", contentType: "image/png" })
      .expect(400);
  });
});

describe("discovery & visibility", () => {
  it("lists only published events that haven't ended; college-only events only for members", async () => {
    const other = await createCollege(ctx.db, "other.edu");
    const otherAdmin = await createCollegeAdmin(ctx.db, other);
    await createEvent(ctx.db, host.id, hostAdmin.id, { title: "Open Hackathon" });
    await createEvent(ctx.db, host.id, hostAdmin.id, { title: "Host Only Meetup", visibility: "COLLEGE_ONLY" });
    await createEvent(ctx.db, host.id, hostAdmin.id, { title: "Secret Draft", status: "DRAFT" });
    await createEvent(ctx.db, host.id, hostAdmin.id, { title: "Old Event", startsInMs: -2 * DAY });
    await createEvent(ctx.db, other.id, otherAdmin.id, { title: "Other Only", visibility: "COLLEGE_ONLY" });

    const titles = async (token?: string) => {
      const req = ctx.http().get("/api/v1/events");
      if (token) req.set("Authorization", `Bearer ${token}`);
      return ((await req.expect(200)).body.items as { title: string }[]).map((e) => e.title).sort();
    };

    expect(await titles()).toEqual(["Open Hackathon"]);
    const member = await createStudent(ctx.db, "m@host.edu", host.id);
    expect(await titles(await tokenFor(ctx, member.id))).toEqual(["Host Only Meetup", "Open Hackathon"]);
    const outsider = await createStudent(ctx.db, "o@gmail.com", host.id); // claims host, personal email
    expect(await titles(await tokenFor(ctx, outsider.id))).toEqual(["Open Hackathon"]);
  });

  it("hidden events return 404 on the detail page (existence not leaked)", async () => {
    const event = await createEvent(ctx.db, host.id, hostAdmin.id, { visibility: "COLLEGE_ONLY" });
    await ctx.http().get(`/api/v1/events/${event.id}`).expect(404);
    const member = await createStudent(ctx.db, "m@host.edu", host.id);
    await ctx.http().get(`/api/v1/events/${event.id}`).set("Authorization", `Bearer ${await tokenFor(ctx, member.id)}`).expect(200);
  });

  it("searches title, tags and college name; prefix-matches the last word", async () => {
    await createEvent(ctx.db, host.id, hostAdmin.id, { title: "Hack Night", tags: ["ai"] });
    await createEvent(ctx.db, host.id, hostAdmin.id, { title: "Dance Battle at Open Air Theatre" });
    const search = async (q: string) =>
      ((await ctx.http().get("/api/v1/events").query({ q }).expect(200)).body.items as { title: string }[]).map((e) => e.title);

    expect(await search("hack")).toEqual(["Hack Night"]);
    expect(await search("hac")).toEqual(["Hack Night"]); // prefix
    expect(await search("ai")).toEqual(["Hack Night"]); // tag, and NOT "Air"
    expect(await search("College host")).toHaveLength(2); // college name
    expect(await search("'; DROP TABLE events; --")).toEqual([]); // harmless
  });

  it("paginates with a cursor without duplicates or gaps", async () => {
    for (let i = 0; i < 5; i++) await createEvent(ctx.db, host.id, hostAdmin.id, { title: `E${i}`, startsInMs: (i + 1) * DAY });
    const page1 = (await ctx.http().get("/api/v1/events?limit=2").expect(200)).body;
    const page2 = (await ctx.http().get(`/api/v1/events?limit=2&cursor=${page1.nextCursor}`).expect(200)).body;
    const page3 = (await ctx.http().get(`/api/v1/events?limit=2&cursor=${page2.nextCursor}`).expect(200)).body;
    const all = [...page1.items, ...page2.items, ...page3.items].map((e: { title: string }) => e.title);
    expect(all).toEqual(["E0", "E1", "E2", "E3", "E4"]);
    expect(page3.nextCursor).toBeNull();
  });

  it("filters by category, college and tag", async () => {
    const other = await createCollege(ctx.db, "other.edu");
    const otherAdmin = await createCollegeAdmin(ctx.db, other);
    await createEvent(ctx.db, host.id, hostAdmin.id, { title: "A", tags: ["music"] });
    await createEvent(ctx.db, other.id, otherAdmin.id, { title: "B" });
    const q = async (query: Record<string, string>) =>
      ((await ctx.http().get("/api/v1/events").query(query).expect(200)).body.items as { title: string }[]).map((e) => e.title);
    expect(await q({ collegeId: other.id })).toEqual(["B"]);
    expect(await q({ tag: "music" })).toEqual(["A"]);
    expect(await q({ category: "HACKATHON" })).toEqual([]);
    await ctx.http().get("/api/v1/events").query({ category: "NOPE" }).expect(400);
  });
});
