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

/**
 * Free email providers. An institute admin must sign up with their college's own email: the part after
 * "@" becomes the college's domain, and every student with that domain becomes a member. Allowing
 * gmail.com here would make every Gmail user a "member" of that college.
 */
export const PUBLIC_EMAIL_DOMAINS: readonly string[] = [
  "gmail.com", "googlemail.com", "yahoo.com", "yahoo.co.in", "yahoo.in", "outlook.com", "outlook.in",
  "hotmail.com", "live.com", "msn.com", "icloud.com", "me.com", "aol.com", "proton.me", "protonmail.com",
  "rediffmail.com", "zoho.com", "zohomail.in", "yandex.com", "gmx.com", "mail.com",
];

/** "Asha@VIT.ac.in" → "vit.ac.in" */
export function emailDomainOf(email: string): string {
  return email.slice(email.lastIndexOf("@") + 1).toLowerCase();
}

const collegeName = z.string().trim().min(3, "Enter your college's name").max(200);

export const studentSignupSchema = z
  .object({
    name: personName,
    email,
    password,
    /** A college registered on CampusPass, or null when "My college isn't listed". */
    collegeId: z.uuid().nullable(),
    /** Typed name when the college isn't listed. */
    collegeName: collegeName.optional(),
  })
  .refine((v) => v.collegeId !== null || !!v.collegeName, {
    message: "Choose your college or type its name",
    path: ["collegeName"],
  });
export type StudentSignupInput = z.input<typeof studentSignupSchema>;

export const collegeSignupSchema = z
  .object({
    adminName: personName,
    collegeName,
    /** The admin's official college email. Its domain becomes the college's domain. */
    adminEmail: email,
    password,
  })
  .refine((v) => !PUBLIC_EMAIL_DOMAINS.includes(emailDomainOf(v.adminEmail)), {
    message: "Use your official college email (not Gmail, Yahoo, Outlook…)",
    path: ["adminEmail"],
  })
  .refine((v) => emailDomainSchema.safeParse(emailDomainOf(v.adminEmail)).success, {
    message: "This email's domain doesn't look valid",
    path: ["adminEmail"],
  });
export type CollegeSignupInput = z.input<typeof collegeSignupSchema>;

export const loginSchema = z.object({
  email,
  password: z.string().min(1, "Enter your password").max(128),
});
export type LoginInput = z.input<typeof loginSchema>;
