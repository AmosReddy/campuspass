import { createCollege, createTestContext, PASSWORD, resetDb, type TestContext } from "./helpers.js";

let ctx: TestContext;
beforeAll(async () => (ctx = await createTestContext()));
afterAll(() => ctx.close());
beforeEach(() => resetDb(ctx.db));

const refreshCookie = (res: { headers: Record<string, unknown> }) =>
  ((res.headers["set-cookie"] as string[] | undefined) ?? []).find((c) => c.startsWith("cp_rt="))?.split(";")[0];

describe("student signup", () => {
  it("creates a student, returns an access token and sets an httpOnly refresh cookie", async () => {
    const res = await ctx
      .http()
      .post("/api/v1/auth/student-signup")
      .send({ name: "Asha", email: "Asha@Gmail.com", password: PASSWORD, collegeId: null, collegeName: "Govt Arts College" })
      .expect(201);
    expect(res.body.accessToken).toEqual(expect.any(String));
    expect(res.body.user).toMatchObject({
      email: "asha@gmail.com",
      isVerifiedMember: false,
      college: null,
      unlistedCollegeName: "Govt Arts College",
    });
    expect((res.headers["set-cookie"] as unknown as string[])[0]).toMatch(/cp_rt=.*HttpOnly/i);
  });

  it("an email on a college's domain makes the student a verified member of that college", async () => {
    const college = await createCollege(ctx.db, "vit.ac.in");
    const other = await createCollege(ctx.db, "nitt.edu");
    const res = await ctx
      .http()
      .post("/api/v1/auth/student-signup")
      // picked the wrong college in the dropdown — the email domain wins
      .send({ name: "Asha", email: "asha@vit.ac.in", password: PASSWORD, collegeId: other.id })
      .expect(201);
    expect(res.body.user.college.id).toBe(college.id);
    expect(res.body.user.isVerifiedMember).toBe(true);
  });

  it("rejects a duplicate email (409) and weak passwords (400)", async () => {
    const body = { name: "Asha", email: "asha@gmail.com", password: PASSWORD, collegeId: null, collegeName: "Govt Arts College" };
    await ctx.http().post("/api/v1/auth/student-signup").send(body).expect(201);
    const dup = await ctx.http().post("/api/v1/auth/student-signup").send(body).expect(409);
    expect(dup.body.error.code).toBe("EMAIL_TAKEN");
    const weak = await ctx.http().post("/api/v1/auth/student-signup").send({ ...body, email: "b@gmail.com", password: "short" }).expect(400);
    expect(weak.body.error.code).toBe("VALIDATION_FAILED");
  });

  it("requires a college: picked from the list or typed", async () => {
    const res = await ctx
      .http()
      .post("/api/v1/auth/student-signup")
      .send({ name: "Asha", email: "asha@gmail.com", password: PASSWORD, collegeId: null })
      .expect(400);
    expect(res.body.error.details.fieldErrors[0].path).toBe("collegeName");
  });

  it("a personal email with a registered college picked: linked to that college but not a member", async () => {
    const college = await createCollege(ctx.db, "vit.ac.in");
    const res = await ctx
      .http()
      .post("/api/v1/auth/student-signup")
      .send({ name: "Karthik", email: "karthik@gmail.com", password: PASSWORD, collegeId: college.id })
      .expect(201);
    expect(res.body.user.college.id).toBe(college.id);
    expect(res.body.user.isVerifiedMember).toBe(false);
  });
});

describe("college (institute admin) signup", () => {
  const college = {
    adminName: "Events Office",
    collegeName: "Vellore Institute of Technology",
    adminEmail: "Events@VIT.ac.in",
    password: PASSWORD,
  };

  it("creates an ACTIVE college whose domain comes from the admin email", async () => {
    const res = await ctx.http().post("/api/v1/auth/college-signup").send(college).expect(201);
    expect(res.body.user.roles).toEqual([{ role: "COLLEGE_ADMIN", collegeId: res.body.user.college.id }]);
    expect(res.body.user.college.name).toBe("Vellore Institute of Technology");
    const row = await ctx.db.college.findUniqueOrThrow({ where: { emailDomain: "vit.ac.in" } });
    expect(row).toMatchObject({ status: "ACTIVE", address: null, city: null });
    expect(await ctx.db.auditLog.count({ where: { action: "college.signup" } })).toBe(1);
  });

  it("students who sign up later with that domain become members", async () => {
    await ctx.http().post("/api/v1/auth/college-signup").send(college).expect(201);
    const res = await ctx
      .http()
      .post("/api/v1/auth/student-signup")
      .send({ name: "Asha", email: "asha@vit.ac.in", password: PASSWORD, collegeId: null, collegeName: "VIT" })
      .expect(201);
    expect(res.body.user.isVerifiedMember).toBe(true);
    expect(res.body.user.unlistedCollegeName).toBeNull();
  });

  it("rejects a second sign-up for the same college domain", async () => {
    await ctx.http().post("/api/v1/auth/college-signup").send(college).expect(201);
    const res = await ctx
      .http()
      .post("/api/v1/auth/college-signup")
      .send({ ...college, adminEmail: "principal@vit.ac.in" })
      .expect(409);
    expect(res.body.error.code).toBe("EMAIL_DOMAIN_TAKEN");
    expect(res.body.error.message).toContain("@vit.ac.in");
  });

  it.each(["me@gmail.com", "me@yahoo.co.in", "me@outlook.com", "me@rediffmail.com"])(
    "rejects a public email provider (%s)",
    async (adminEmail) => {
      const res = await ctx.http().post("/api/v1/auth/college-signup").send({ ...college, adminEmail }).expect(400);
      expect(res.body.error.details.fieldErrors[0].path).toBe("adminEmail");
      expect(await ctx.db.college.count()).toBe(0);
    },
  );
});

describe("login, refresh, logout", () => {
  beforeEach(async () => {
    await ctx
      .http()
      .post("/api/v1/auth/student-signup")
      .send({ name: "Asha", email: "asha@gmail.com", password: PASSWORD, collegeId: null, collegeName: "Govt Arts College" })
      .expect(201);
  });

  it("logs in, and rejects a wrong password or unknown email with the same error", async () => {
    await ctx.http().post("/api/v1/auth/login").send({ email: "asha@gmail.com", password: PASSWORD }).expect(200);
    const wrong = await ctx.http().post("/api/v1/auth/login").send({ email: "asha@gmail.com", password: "Wrong1234" }).expect(401);
    const unknown = await ctx.http().post("/api/v1/auth/login").send({ email: "nobody@gmail.com", password: PASSWORD }).expect(401);
    expect(wrong.body.error).toMatchObject({ code: "INVALID_CREDENTIALS" });
    expect(unknown.body.error.message).toBe(wrong.body.error.message);
  });

  it("/me needs a valid token", async () => {
    await ctx.http().get("/api/v1/me").expect(401);
    await ctx.http().get("/api/v1/me").set("Authorization", "Bearer garbage").expect(401);
    const login = await ctx.http().post("/api/v1/auth/login").send({ email: "asha@gmail.com", password: PASSWORD });
    const me = await ctx.http().get("/api/v1/me").set("Authorization", `Bearer ${login.body.accessToken}`).expect(200);
    expect(me.body.email).toBe("asha@gmail.com");
  });

  it("rotates refresh tokens and detects reuse of an old one (logs the whole session out)", async () => {
    const login = await ctx.http().post("/api/v1/auth/login").send({ email: "asha@gmail.com", password: PASSWORD });
    const first = refreshCookie(login)!;

    const r1 = await ctx.http().post("/api/v1/auth/refresh").set("Cookie", first).expect(200);
    const second = refreshCookie(r1)!;
    expect(second).not.toBe(first);

    // an attacker replays the first (already rotated) token → reuse detected
    await ctx.http().post("/api/v1/auth/refresh").set("Cookie", first).expect(401);
    // …and the legitimate newer token was revoked too
    await ctx.http().post("/api/v1/auth/refresh").set("Cookie", second).expect(401);
  });

  it("logout revokes the refresh token", async () => {
    const login = await ctx.http().post("/api/v1/auth/login").send({ email: "asha@gmail.com", password: PASSWORD });
    const cookie = refreshCookie(login)!;
    await ctx.http().post("/api/v1/auth/logout").set("Cookie", cookie).expect(204);
    await ctx.http().post("/api/v1/auth/refresh").set("Cookie", cookie).expect(401);
  });
});

it("health endpoints respond", async () => {
  await ctx.http().get("/api/v1/health/live").expect(200);
  const ready = await ctx.http().get("/api/v1/health/ready").expect(200);
  expect(ready.body).toEqual({ status: "ok", database: "ok", redis: "ok" });
});

it("every response carries a request id, and errors include it", async () => {
  const res = await ctx.http().get("/api/v1/me").set("X-Request-Id", "trace-me-123").expect(401);
  expect(res.headers["x-request-id"]).toBe("trace-me-123");
  expect(res.body.error.requestId).toBe("trace-me-123");
});
