import { describe, expect, it } from "vitest";
import { signTicketToken, verifyTicketToken } from "./ticket-token.js";

const SECRET = "test-secret-that-is-at-least-32-characters-long";
const claims = {
  jti: "8a3f8c1e-1111-4a4a-9b9b-000000000001",
  eventId: "8a3f8c1e-2222-4a4a-9b9b-000000000002",
  registrationId: "8a3f8c1e-3333-4a4a-9b9b-000000000003",
};

describe("ticket tokens", () => {
  it("round-trips claims", async () => {
    const token = await signTicketToken(claims, SECRET, new Date());
    await expect(verifyTicketToken(token, SECRET)).resolves.toEqual(claims);
  });

  it("is deterministic for the same ticket", async () => {
    const at = new Date("2026-12-01T00:00:00Z");
    expect(await signTicketToken(claims, SECRET, at)).toBe(await signTicketToken(claims, SECRET, at));
  });

  it("rejects a token signed with another secret", async () => {
    const token = await signTicketToken(claims, "another-secret-that-is-also-32-chars-long!!", new Date());
    await expect(verifyTicketToken(token, SECRET)).resolves.toBeNull();
  });

  it("rejects a tampered payload", async () => {
    const token = await signTicketToken(claims, SECRET, new Date());
    const [h, p, s] = token.split(".");
    const payload = JSON.parse(Buffer.from(p!, "base64url").toString());
    payload.eid = "someone-elses-event";
    const forged = [h, Buffer.from(JSON.stringify(payload)).toString("base64url"), s].join(".");
    await expect(verifyTicketToken(forged, SECRET)).resolves.toBeNull();
  });

  it("rejects garbage", async () => {
    await expect(verifyTicketToken("not-a-jwt-at-all-xxxxxxxxxxxxxxx", SECRET)).resolves.toBeNull();
  });
});
