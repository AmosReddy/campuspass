/**
 * Response shapes of the API (the "contract" between api and web).
 * Dates travel as ISO strings in UTC.
 */
import type {
  CollegeStatus,
  EventCategory,
  EventStatus,
  EventVisibility,
  RegistrationStatus,
  Role,
} from "./enums.js";

export interface Page<T> {
  items: T[];
  /** Pass back as `cursor` to get the next page; null when there are no more. */
  nextCursor: string | null;
}

export interface RoleAssignmentView {
  role: Role;
  collegeId: string | null;
}

export interface MeView {
  id: string;
  name: string;
  email: string;
  roles: RoleAssignmentView[];
  /** College the user belongs to on CampusPass (students) or administers (college admins). */
  college: CollegeSummary | null;
  /** College name a student typed because their college isn't registered yet. */
  unlistedCollegeName: string | null;
  /** True when the user's email domain matches their college's domain (unlocks college-only events). */
  isVerifiedMember: boolean;
}

export interface AuthResponse {
  accessToken: string;
  /** Seconds until the access token expires. */
  expiresIn: number;
  user: MeView;
}

export interface CollegeSummary {
  id: string;
  name: string;
  city: string | null;
}

export interface CollegeView extends CollegeSummary {
  address: string | null;
  emailDomain: string;
  status: CollegeStatus;
}

export interface EventSummary {
  id: string;
  title: string;
  category: EventCategory;
  tags: string[];
  venue: string;
  startsAt: string;
  endsAt: string;
  registrationClosesAt: string;
  capacity: number;
  spotsLeft: number;
  visibility: EventVisibility;
  status: EventStatus;
  posterUrl: string | null;
  college: CollegeSummary;
}

export interface EventDetail extends EventSummary {
  description: string;
  /** Server-computed: is registration open right now (published, before closing time, seats or not)? */
  registrationOpen: boolean;
}

/** Event as the hosting college admin sees it. */
export interface AdminEventView extends EventDetail {
  /** Seats currently taken (held + confirmed). */
  reserved: number;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RegistrationStats {
  confirmed: number;
  held: number;
  checkedIn: number;
  cancelled: number;
}

/** GET /events/:id/my-registration — the viewer's registration for one event (or null). */
export interface MyRegistrationView {
  id: string;
  eventId: string;
  status: RegistrationStatus;
  /** Only for HELD: when the seat is released if the form isn't submitted. */
  holdExpiresAt: string | null;
}

export interface HoldView {
  registrationId: string;
  eventId: string;
  status: RegistrationStatus;
  holdExpiresAt: string;
}

export interface TicketView {
  registrationId: string;
  ticketId: string;
  status: RegistrationStatus;
  /** Signed token encoded in the QR code. Present only for CONFIRMED registrations. */
  qrToken: string | null;
  /** data: URL of the QR image (PNG). */
  qrImage: string | null;
  checkedInAt: string | null;
  attendee: { fullName: string; email: string };
  event: Pick<EventSummary, "id" | "title" | "venue" | "startsAt" | "endsAt" | "posterUrl" | "college">;
}

export interface RegistrantView {
  registrationId: string;
  status: RegistrationStatus;
  fullName: string | null;
  email: string;
  phone: string | null;
  department: string | null;
  yearOfStudy: number | null;
  studentCollege: string | null;
  registeredAt: string;
  checkedInAt: string | null;
}

export interface CheckinResult {
  status: "CHECKED_IN";
  attendeeName: string;
  eventTitle: string;
  checkedInAt: string;
}
