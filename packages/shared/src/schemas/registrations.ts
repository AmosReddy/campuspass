import { z } from "zod";

/** The "basic details" form a student fills while their seat is held. */
export const confirmRegistrationSchema = z.object({
  fullName: z.string().trim().min(2, "Enter your full name").max(100),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[0-9][0-9 -]{8,15}$/, "Enter a valid phone number"),
  department: z.string().trim().min(2, "Enter your department").max(100),
  yearOfStudy: z.coerce.number().int().min(1, "Year must be 1–6").max(6, "Year must be 1–6"),
});
export type ConfirmRegistrationInput = z.input<typeof confirmRegistrationSchema>;

export const checkinSchema = z.object({
  /** The signed token read from the QR code. */
  token: z.string().min(20).max(2000),
});
export type CheckinInput = z.input<typeof checkinSchema>;
