import { z } from "zod";
import {
  EVENT_CAPACITY_MAX,
  PAGE_SIZE_DEFAULT,
  PAGE_SIZE_MAX,
} from "../constants.js";
import { EventCategory, EventVisibility } from "../enums.js";

const isoDateTime = z.iso.datetime({ offset: true, message: "Must be an ISO date-time" });

const eventFields = {
  title: z.string().trim().min(3, "Title is too short").max(150),
  description: z.string().trim().min(10, "Describe the event in a few lines").max(5000),
  category: z.enum(EventCategory),
  tags: z.array(z.string().trim().toLowerCase().min(1).max(30)).max(10, "At most 10 tags"),
  venue: z.string().trim().min(2, "Enter the venue").max(200),
  startsAt: isoDateTime,
  endsAt: isoDateTime,
  registrationClosesAt: isoDateTime,
  capacity: z.coerce
    .number()
    .int("Capacity must be a whole number")
    .min(1, "Capacity must be at least 1")
    .max(EVENT_CAPACITY_MAX),
  visibility: z.enum(EventVisibility),
};

interface EventTimes {
  startsAt: string;
  endsAt: string;
  /** Optional: when omitted, registration stays open until the event starts. */
  registrationClosesAt?: string;
}

/** Rules about time that apply whenever all three dates are known. Exported so the API can re-check after a PATCH. */
export function eventTimeErrors(v: EventTimes): { path: keyof EventTimes; message: string }[] {
  const errors: { path: keyof EventTimes; message: string }[] = [];
  const start = Date.parse(v.startsAt);
  if (Date.parse(v.endsAt) <= start) {
    errors.push({ path: "endsAt", message: "End time must be after the start time" });
  }
  if (v.registrationClosesAt && Date.parse(v.registrationClosesAt) > start) {
    errors.push({ path: "registrationClosesAt", message: "Registration must close at or before the start time" });
  }
  return errors;
}

/**
 * The post-event form sends title, description, venue, start, end, visibility and capacity.
 * Category/tags/registration-closing time are optional (defaults: Other, none, "until it starts").
 * `publish: true` = the "Post" button (create and publish in one step); false = "Save as draft".
 */
export const createEventSchema = z
  .object({
    ...eventFields,
    category: eventFields.category.default("OTHER"),
    tags: eventFields.tags.default([]),
    registrationClosesAt: eventFields.registrationClosesAt.optional(),
    publish: z.boolean().default(false),
  })
  .superRefine((v, ctx) => {
    for (const e of eventTimeErrors(v)) ctx.addIssue({ code: "custom", path: [e.path], message: e.message });
  });
export type CreateEventInput = z.input<typeof createEventSchema>;
export type CreateEventData = z.output<typeof createEventSchema>;

/** PATCH: every field optional; the API re-checks the time rules against the stored values. */
export const updateEventSchema = z.object(eventFields).partial();
export type UpdateEventInput = z.input<typeof updateEventSchema>;
export type UpdateEventData = z.output<typeof updateEventSchema>;

export const listEventsQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  category: z.enum(EventCategory).optional(),
  collegeId: z.uuid().optional(),
  tag: z.string().trim().toLowerCase().max(30).optional(),
  /** Only events starting on/after this date. Defaults to "now" on the server. */
  from: isoDateTime.optional(),
  to: isoDateTime.optional(),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(PAGE_SIZE_MAX).default(PAGE_SIZE_DEFAULT),
});
export type ListEventsQuery = z.output<typeof listEventsQuerySchema>;
