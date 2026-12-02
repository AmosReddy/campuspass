import { describe, expect, it } from "vitest";
import { confirmRegistrationSchema, phoneSchema } from "./index.js";

describe("phone numbers on the registration form", () => {
  it.each([
    ["9876543210", "+919876543210"],
    ["98765 43210", "+919876543210"],
    ["+91 98765-43210", "+919876543210"],
    ["09876543210", "+919876543210"],
    ["(+91) 98765 43210", "+919876543210"],
    ["+1 415 555 2671", "+14155552671"],
  ])("accepts %s and stores %s", (input, stored) => {
    expect(phoneSchema.parse(input)).toBe(stored);
  });

  it.each(["12345", "5876543210", "98765432101", "abcdefghij", "+91 12345 67890", ""])("rejects %s", (input) => {
    expect(phoneSchema.safeParse(input).success).toBe(false);
  });
});

describe("registration form", () => {
  it("needs name, college and phone; extra fields like email are ignored", () => {
    const r = confirmRegistrationSchema.parse({
      fullName: " Asha Kumar ",
      collegeName: "VIT",
      phone: "98765 43210",
      email: "someone-else@example.com",
    });
    expect(r).toEqual({ fullName: "Asha Kumar", collegeName: "VIT", phone: "+919876543210" });
  });

  it("reports each missing field", () => {
    const r = confirmRegistrationSchema.safeParse({ fullName: "", collegeName: "", phone: "" });
    expect(r.success).toBe(false);
    expect(r.error!.issues.map((i) => i.path[0])).toEqual(expect.arrayContaining(["fullName", "collegeName", "phone"]));
  });
});
