/** How long a seat is held while the student fills the registration form. */
export const HOLD_DURATION_MINUTES = 10;
export const HOLD_DURATION_MS = HOLD_DURATION_MINUTES * 60 * 1000;

/** Volunteers/admins may check people in from this long before the event starts until it ends. */
export const CHECKIN_OPENS_BEFORE_START_MS = 2 * 60 * 60 * 1000;

export const POSTER_MAX_BYTES = 2 * 1024 * 1024;
export const POSTER_ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export type PosterContentType = (typeof POSTER_ALLOWED_TYPES)[number];

export const EVENT_CAPACITY_MAX = 100_000;
export const PAGE_SIZE_DEFAULT = 12;
export const PAGE_SIZE_MAX = 50;

/** Header the client sends so a retried request does not create a second registration. */
export const IDEMPOTENCY_HEADER = "idempotency-key";

/** Names of domain events written to the outbox table. */
export const OutboxEventType = {
  REGISTRATION_CONFIRMED: "registration.confirmed",
  /** A ticket was scanned at the gate → send the "welcome to the event" email. */
  CHECKIN_COMPLETED: "checkin.completed",
} as const;
export type OutboxEventType = (typeof OutboxEventType)[keyof typeof OutboxEventType];

/** BullMQ queue + job names (shared by api and worker). */
export const Queues = {
  EMAIL: "email",
  HOLDS: "holds",
} as const;
export const Jobs = {
  SEND_TICKET_EMAIL: "send-ticket-email",
  SEND_WELCOME_EMAIL: "send-welcome-email",
  EXPIRE_HOLD: "expire-hold",
  SWEEP_EXPIRED_HOLDS: "sweep-expired-holds",
  RESEND_MISSING_TICKET_EMAILS: "resend-missing-ticket-emails",
} as const;
