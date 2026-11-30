import type { Role } from "@campuspass/shared";

/** Who is making the request — decoded from the access token and attached to `req.user`. */
export interface AuthUser {
  id: string;
  email: string;
  roles: { role: Role; collegeId: string | null }[];
  /**
   * College whose email domain matches the user's email (null if none). This is what unlocks
   * COLLEGE_ONLY events — NOT the college they picked at signup.
   */
  memberCollegeId: string | null;
}

export function hasRole(user: AuthUser | undefined, role: Role): boolean {
  return !!user?.roles.some((r) => r.role === role);
}

/** College this user administers, or null. */
export function adminCollegeId(user: AuthUser | undefined): string | null {
  return user?.roles.find((r) => r.role === "COLLEGE_ADMIN")?.collegeId ?? null;
}
