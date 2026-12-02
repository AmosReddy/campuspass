/** v1 Phase 3 — college search, college pages and posting events. */
import {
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
let adminToken: string;

beforeEach(async () => {
  await resetDb(ctx.db);
  host = await ctx.db.college.create({ data: { name: "Vellore Institute of Technology", emailDomain: "vit.ac.in" } });
  adminToken = await tokenFor(ctx, (await createCollegeAdmin(ctx.db, host)).id);
});

const iso = (msFromNow: number) => new Date(Date.now() + msFromNow).toISOString();
const postBody = (over: Record<string, unknown> = {}) => ({
  title: "Robotics Workshop",
  description: "Build a line-following robot from scratch.",
  venue: "Lab 3",
  startsAt: iso(3 * DAY),
  endsAt: iso(3 * DAY + 3 * HOUR),
  capacity: 30,
  visibility: "OPEN",
  publish: true,
  ...over,
});

describe("college search", () => {
  it("finds registered colleges by part of the name, any case", async () => {
    await createCollege(ctx.db, "nitt.edu"); // named "College nitt.edu"
    const res = await ctx.http().get("/api/v1/colleges").query({ q: "vellore" }).expect(200);
    expect(res.body.items).toEqual([{ id: host.id, name: "Vellore Institute of Technology", city: null }]);
    expect((await ctx.http().get("/api/v1/colleges").query({ q: "INSTITUTE OF" }).expect(200)).body.items).toHaveLength(1);
  });

  it("also finds a college by its short name via the email domain (\"nit\" → nitt.edu)", async () => {
    const nitt = await ctx.db.college.create({ data: { name: "National Institute of Technology Trichy", emailDomain: "nitt.edu" } });
    const res = await ctx.http().get("/api/v1/colleges").query({ q: "NIT" }).expect(200);
    expect(res.body.items.map((c: { id: string }) => c.id)).toEqual([nitt.id]);
  });

  it("returns nothing for a college that isn't registered (→ 'not available' in the UI)", async () => {
    const res = await ctx.http().get("/api/v1/colleges").query({ q: "Harvard" }).expect(200);
    expect(res.body.items).toEqual([]);
  });

  it("hides colleges that aren't active and treats wildcards literally", async () => {
    await ctx.db.college.create({ data: { name: "Pending College", emailDomain: "pending.edu", status: "PENDING" } });
    expect((await ctx.http().get("/api/v1/colleges").query({ q: "pending" }).expect(200)).body.items).toEqual([]);
    expect((await ctx.http().get("/api/v1/colleges").query({ q: "%%" }).expect(200)).body.items).toEqual([]);
    expect((await ctx.http().get("/api/v1/colleges").query({ q: "__" }).expect(200)).body.items).toEqual([]);
  });

  it("needs at least 2 letters", async () => {
    await ctx.http().get("/api/v1/colleges").query({ q: "v" }).expect(400);
  });

  it("GET /colleges/:id returns the college or 404", async () => {
    await ctx.http().get(`/api/v1/colleges/${host.id}`).expect(200);
    await ctx.http().get("/api/v1/colleges/00000000-0000-4000-8000-000000000000").expect(404);
  });
});

describe("a college's events (home page / college page)", () => {
  it("members see open + college-only; others (incl. personal-email students who picked it) see only open", async () => {
    const adminId = (await ctx.db.user.findFirstOrThrow({ where: { email: { endsWith: "@vit.ac.in" } } })).id;
    await createEvent(ctx.db, host.id, adminId, { title: "Open Hack" });
    await createEvent(ctx.db, host.id, adminId, { title: "VIT Only Meetup", visibility: "COLLEGE_ONLY" });

    const titles = async (token?: string) => {
      const req = ctx.http().get("/api/v1/events").query({ collegeId: host.id });
      if (token) req.set("Authorization", `Bearer ${token}`);
      return ((await req.expect(200)).body.items as { title: string }[]).map((e) => e.title).sort();
    };
    const member = await createStudent(ctx.db, "asha@vit.ac.in", host.id);
    const claimer = await createStudent(ctx.db, "karthik@gmail.com", host.id);
    expect(await titles(await tokenFor(ctx, member.id))).toEqual(["Open Hack", "VIT Only Meetup"]);
    expect(await titles(await tokenFor(ctx, claimer.id))).toEqual(["Open Hack"]);
    expect(await titles()).toEqual(["Open Hack"]);
  });
});

describe("posting an event", () => {
  const post = (body: object, key?: string) => {
    const req = ctx.http().post("/api/v1/college/events").set("Authorization", `Bearer ${adminToken}`);
    if (key) req.set("Idempotency-Key", key);
    return req.send(body);
  };

  it("'Post' publishes immediately; registration stays open until the start", async () => {
    const res = await post(postBody()).expect(201);
    expect(res.body).toMatchObject({ status: "PUBLISHED", category: "OTHER", tags: [], registrationOpen: true });
    expect(res.body.registrationClosesAt).toBe(res.body.startsAt);
    // visible to everyone right away
    await ctx.http().get(`/api/v1/events/${res.body.id}`).expect(200);
  });

  it("'Save as draft' keeps it private", async () => {
    const res = await post(postBody({ publish: false })).expect(201);
    expect(res.body.status).toBe("DRAFT");
    await ctx.http().get(`/api/v1/events/${res.body.id}`).expect(404);
  });

  it("a double-click on Post (same Idempotency-Key) creates exactly one event", async () => {
    const body = postBody(); // a double-click resends the SAME body (built once — it contains timestamps)
    const results = await Promise.all(Array.from({ length: 5 }, () => post(body, "post-click-0001")));
    for (const r of results) expect(r.status).toBe(201);
    expect(new Set(results.map((r) => r.body.id)).size).toBe(1);
    expect(await ctx.db.event.count()).toBe(1);
  });

  it("the same key with a different event is rejected", async () => {
    await post(postBody(), "post-click-0002").expect(201);
    const res = await post(postBody({ title: "Something else" }), "post-click-0002").expect(422);
    expect(res.body.error.code).toBe("IDEMPOTENCY_KEY_REUSED");
  });

  it("rejects a start in the past, an end before the start and a capacity below 1", async () => {
    await post(postBody({ startsAt: iso(-HOUR), endsAt: iso(HOUR) })).expect(400);
    const bad = await post(postBody({ endsAt: iso(DAY) })).expect(400);
    expect(bad.body.error.details.fieldErrors[0].path).toBe("endsAt");
    await post(postBody({ capacity: 0 })).expect(400);
  });

  it("moving the start earlier also moves the registration closing time", async () => {
    const created = (await post(postBody()).expect(201)).body;
    const earlier = iso(2 * DAY);
    const res = await ctx
      .http()
      .patch(`/api/v1/college/events/${created.id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ startsAt: earlier })
      .expect(200);
    expect(res.body.registrationClosesAt).toBe(res.body.startsAt);
  });
});
