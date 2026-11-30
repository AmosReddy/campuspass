/**
 * Enums shared by every app. They mirror the Prisma enums in packages/db/prisma/schema.prisma —
 * keep both in sync (a unit test in packages/db checks this).
 */

export const Role = {
  STUDENT: "STUDENT",
  COLLEGE_ADMIN: "COLLEGE_ADMIN",
  PLATFORM_ADMIN: "PLATFORM_ADMIN",
} as const;
export type Role = (typeof Role)[keyof typeof Role];

export const CollegeStatus = {
  PENDING: "PENDING",
  ACTIVE: "ACTIVE",
  REJECTED: "REJECTED",
} as const;
export type CollegeStatus = (typeof CollegeStatus)[keyof typeof CollegeStatus];

export const EventVisibility = {
  /** Anyone can see and register. */
  OPEN: "OPEN",
  /** Only verified students of the host college (email domain match) can see and register. */
  COLLEGE_ONLY: "COLLEGE_ONLY",
} as const;
export type EventVisibility = (typeof EventVisibility)[keyof typeof EventVisibility];

export const EventStatus = {
  DRAFT: "DRAFT",
  PUBLISHED: "PUBLISHED",
  CANCELLED: "CANCELLED",
} as const;
export type EventStatus = (typeof EventStatus)[keyof typeof EventStatus];

export const EventCategory = {
  HACKATHON: "HACKATHON",
  WORKSHOP: "WORKSHOP",
  TECH_TALK: "TECH_TALK",
  CULTURAL: "CULTURAL",
  COMPETITION: "COMPETITION",
  SPORTS: "SPORTS",
  OTHER: "OTHER",
} as const;
export type EventCategory = (typeof EventCategory)[keyof typeof EventCategory];

/**
 * Life cycle of one seat:
 *   HELD ──confirm──▶ CONFIRMED ──cancel──▶ CANCELLED
 *    │ └─timeout──▶ EXPIRED
 *    └──release──▶ RELEASED
 * HELD and CONFIRMED count against capacity ("active").
 */
export const RegistrationStatus = {
  HELD: "HELD",
  CONFIRMED: "CONFIRMED",
  EXPIRED: "EXPIRED",
  RELEASED: "RELEASED",
  CANCELLED: "CANCELLED",
} as const;
export type RegistrationStatus = (typeof RegistrationStatus)[keyof typeof RegistrationStatus];

export const ACTIVE_REGISTRATION_STATUSES: readonly RegistrationStatus[] = [
  RegistrationStatus.HELD,
  RegistrationStatus.CONFIRMED,
];
