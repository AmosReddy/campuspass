/**
 * Small pure rules shared by api and web. Pure = no database, easy to unit test.
 */

/** "Is this email address part of that college's email domain?" — exact domain match, case-insensitive. */
export function emailMatchesDomain(email: string, domain: string): boolean {
  const at = email.lastIndexOf("@");
  if (at < 0) return false;
  return email.slice(at + 1).toLowerCase() === domain.toLowerCase();
}

export interface RegistrationWindow {
  status: string;
  startsAt: Date;
  registrationClosesAt: Date;
}

/** Registration is open only for published events, before they close and before they start. */
export function isRegistrationOpen(e: RegistrationWindow, now: Date = new Date()): boolean {
  return (
    e.status === "PUBLISHED" &&
    now.getTime() < e.registrationClosesAt.getTime() &&
    now.getTime() < e.startsAt.getTime()
  );
}
