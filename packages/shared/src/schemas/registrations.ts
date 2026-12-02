import { z } from "zod";

/**
 * Phone numbers: an Indian mobile (10 digits starting 6–9, optional +91 / 0) or any international
 * number written with +country code. Spaces, dashes and brackets are allowed while typing and are
 * removed before saving, so "98765 43210" and "+91-98765-43210" are stored the same way.
 */
const INDIAN_MOBILE = /^(?:\+91|0)?[6-9]\d{9}$/;
// "+91…" must follow the Indian rule; other "+country" numbers just need a sensible length.
const INDIAN_OR_INTERNATIONAL = /^(?:(?:\+91|0)?[6-9]\d{9}|\+(?!91)[1-9]\d{7,14})$/;

export const phoneSchema = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s\-()]/g, ""))
  .pipe(
    z
      .string()
      .regex(INDIAN_OR_INTERNATIONAL, "Enter a 10-digit mobile number (or +country code)")
      .transform((v) => (INDIAN_MOBILE.test(v) ? `+91${v.slice(-10)}` : v)),
  );

/**
 * The registration form a student fills while their seat is held: name, college, phone.
 * The email is NOT part of the form data — tickets always go to the account's email.
 */
export const confirmRegistrationSchema = z.object({
  fullName: z.string().trim().min(2, "Enter your full name").max(100),
  collegeName: z.string().trim().min(2, "Enter your college").max(200),
  phone: phoneSchema,
});
export type ConfirmRegistrationInput = z.input<typeof confirmRegistrationSchema>;

export const checkinSchema = z.object({
  /** The signed token read from the QR code. */
  token: z.string().min(20).max(2000),
});
export type CheckinInput = z.input<typeof checkinSchema>;
