import { describe, expect, it } from "vitest";
import {
  collegeSignupSchema,
  createEventSchema,
  emailDomainOf,
  emailMatchesDomain,
  isRegistrationOpen,
  studentSignupSchema,
} from "./index.js";

describe("emailMatchesDomain", () => {
  it("matches the exact domain, case-insensitively", () => {
    expect(emailMatchesDomain("asha@VIT.ac.in", "vit.ac.in")).toBe(true);
  });
  it("rejects look-alike and sub-domains", () => {
    expect(emailMatchesDomain("asha@evilvit.ac.in", "vit.ac.in")).toBe(false);
    expect(emailMatchesDomain("asha@vit.ac.in.evil.com", "vit.ac.in")).toBe(false);
    expect(emailMatchesDomain("asha@cs.vit.ac.in", "vit.ac.in")).toBe(false);
  });
  it("handles malformed input", () => {
    expect(emailMatchesDomain("no-at-sign", "vit.ac.in")).toBe(false);
  });
});

describe("isRegistrationOpen", () => {
  const now = new Date("2026-12-01T10:00:00Z");
  const base = {
    status: "PUBLISHED",
    startsAt: new Date("2026-12-05T10:00:00Z"),
    registrationClosesAt: new Date("2026-12-04T10:00:00Z"),
  };
  it("is open for a published future event", () => expect(isRegistrationOpen(base, now)).toBe(true));
  it("is closed for drafts and cancelled events", () => {
    expect(isRegistrationOpen({ ...base, status: "DRAFT" }, now)).toBe(false);
    expect(isRegistrationOpen({ ...base, status: "CANCELLED" }, now)).toBe(false);
  });
  it("is closed after the closing time", () => {
    expect(isRegistrationOpen(base, new Date("2026-12-04T10:00:00Z"))).toBe(false);
  });
});

describe("schemas", () => {
  it("normalises student email to lower case", () => {
    const r = studentSignupSchema.parse({ name: "Asha", email: " Asha@VIT.ac.in ", password: "secret123", collegeId: null, collegeName: "VIT" });
    expect(r.email).toBe("asha@vit.ac.in");
  });

  it("rejects public email providers for institute admins and derives the domain", () => {
    const base = { adminName: "Events Office", collegeName: "VIT Vellore", password: "secret123" };
    expect(collegeSignupSchema.safeParse({ ...base, adminEmail: "office@gmail.com" }).success).toBe(false);
    expect(collegeSignupSchema.safeParse({ ...base, adminEmail: "office@vit.ac.in" }).success).toBe(true);
    expect(emailDomainOf("Office@VIT.ac.in")).toBe("vit.ac.in");
  });

  it("requires a student to pick a college or type one", () => {
    const base = { name: "Asha", email: "asha@gmail.com", password: "secret123" };
    expect(studentSignupSchema.safeParse({ ...base, collegeId: null }).success).toBe(false);
    expect(studentSignupSchema.safeParse({ ...base, collegeId: null, collegeName: "Govt Arts College" }).success).toBe(true);
  });

  it("rejects events that end before they start or close after start", () => {
    const r = createEventSchema.safeParse({
      title: "Hack Night",
      description: "An overnight hackathon",
      category: "HACKATHON",
      venue: "Main Hall",
      startsAt: "2026-12-05T10:00:00Z",
      endsAt: "2026-12-05T09:00:00Z",
      registrationClosesAt: "2026-12-06T10:00:00Z",
      capacity: 50,
      visibility: "OPEN",
    });
    expect(r.success).toBe(false);
    const paths = r.error!.issues.map((i) => i.path.join("."));
    expect(paths).toEqual(expect.arrayContaining(["endsAt", "registrationClosesAt"]));
  });
});
