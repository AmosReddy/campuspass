/**
 * The database enums (Prisma) and the shared enums (used by web + api) must never drift apart —
 * otherwise the API could send a status the frontend doesn't know, or vice versa.
 */
import { describe, expect, it } from "vitest";
import * as shared from "@campuspass/shared";
import * as db from "./generated/prisma/enums.js";

const pairs = [
  ["Role", db.Role, shared.Role],
  ["CollegeStatus", db.CollegeStatus, shared.CollegeStatus],
  ["EventVisibility", db.EventVisibility, shared.EventVisibility],
  ["EventStatus", db.EventStatus, shared.EventStatus],
  ["EventCategory", db.EventCategory, shared.EventCategory],
  ["RegistrationStatus", db.RegistrationStatus, shared.RegistrationStatus],
] as const;

describe("enums are in sync between Prisma and @campuspass/shared", () => {
  it.each(pairs)("%s", (_name, dbEnum, sharedEnum) => {
    expect(Object.values(dbEnum).sort()).toEqual(Object.values(sharedEnum).sort());
  });
});
