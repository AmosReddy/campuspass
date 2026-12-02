import { z } from "zod";

// Trim + lower-case FIRST, then validate (so " Asha@VIT.ac.in " is accepted as "asha@vit.ac.in").
const email = z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address").max(254));

const password = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(128, "Password is too long")
  .regex(/[A-Za-z]/, "Password must contain a letter")
  .regex(/[0-9]/, "Password must contain a number");

const personName = z.string().trim().min(2, "Name is too short").max(100);

/** e.g. "vit.ac.in" — lower-case, no "@", no protocol. */
export const emailDomainSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(
    /^(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))+$/,
    "Enter a domain like vit.ac.in (without @)",
  );

export const studentSignupSchema = z.object({
  name: personName,
  email,
  password,
  /** College the student says they belong to; null = "Other / not listed". */
  collegeId: z.uuid().nullable(),
});
export type StudentSignupInput = z.input<typeof studentSignupSchema>;

export const collegeSignupSchema = z
  .object({
    collegeName: z.string().trim().min(3, "College name is too short").max(200),
    address: z.string().trim().min(5, "Address is too short").max(500),
    city: z.string().trim().min(2).max(100),
    emailDomain: emailDomainSchema,
    adminName: personName,
    adminEmail: email,
    password,
  })
  .refine((v) => v.adminEmail.endsWith(`@${v.emailDomain}`), {
    message: "Admin email must belong to the college's email domain",
    path: ["adminEmail"],
  });
export type CollegeSignupInput = z.input<typeof collegeSignupSchema>;

export const loginSchema = z.object({
  email,
  password: z.string().min(1, "Enter your password").max(128),
});
export type LoginInput = z.input<typeof loginSchema>;
