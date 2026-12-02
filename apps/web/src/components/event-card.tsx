import Link from "next/link";
import type { EventSummary } from "@campuspass/shared";
import { categoryLabel, dayAndMonth, timeRange } from "@/lib/format";
import { cn } from "./ui";

/** Big date block on the left of every ticket-shaped card. */
export function DateStub({ iso, className }: { iso: string; className?: string }) {
  const { day, month, weekday } = dayAndMonth(iso);
  return (
    <div className={cn("flex w-24 shrink-0 flex-col items-center justify-center py-4 text-center", className)}>
      <span className="text-sm font-semibold text-ink-soft">{weekday}</span>
      <span className="font-display text-5xl font-extrabold leading-none text-ink">{day}</span>
      <span className="text-sm font-semibold text-marigold-deep">{month}</span>
    </div>
  );
}

export function SeatsLeft({ spotsLeft, capacity }: { spotsLeft: number; capacity: number }) {
  if (spotsLeft === 0) return <span className="font-semibold text-rust">Full</span>;
  const low = spotsLeft <= Math.max(3, capacity * 0.1);
  return (
    <span className={cn("font-semibold", low ? "text-marigold-deep" : "text-teal")}>
      {spotsLeft} {spotsLeft === 1 ? "spot" : "spots"} left
    </span>
  );
}

/** "Workshop at VIT" — or just the college when the category is the default "Other". */
export function eventKicker(event: Pick<EventSummary, "category" | "college">): string {
  return event.category === "OTHER" ? event.college.name : `${categoryLabel[event.category]} at ${event.college.name}`;
}

/**
 * An event in the list, drawn as a ticket stub: date | perforation | details | poster.
 * `href` lets the admin pages link to their management page; `badge` shows e.g. "Draft".
 */
export function EventCard({ event, href, badge }: { event: EventSummary; href?: string; badge?: React.ReactNode }) {
  return (
    <Link
      href={href ?? `/events/${event.id}`}
      className="ticket group flex min-h-36 shadow-[0_1px_0_var(--color-line)] transition-transform focus-visible:outline-offset-4 motion-safe:hover:-translate-y-0.5"
      style={{ ["--notch-at" as string]: "96px" }}
    >
      <DateStub iso={event.startsAt} />
      <div className="perforation flex min-w-0 flex-1 flex-col gap-1.5 px-5 py-4">
        <p className="flex flex-wrap items-center gap-2 text-sm text-ink-soft">
          {eventKicker(event)}
          {badge}
        </p>
        <h3 className="text-xl font-bold group-hover:underline group-hover:decoration-marigold group-hover:decoration-2 group-hover:underline-offset-4">
          {event.title}
        </h3>
        <p className="text-sm text-ink-soft">
          {timeRange(event.startsAt, event.endsAt)}, {event.venue}
        </p>
        <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-sm">
          <SeatsLeft spotsLeft={event.spotsLeft} capacity={event.capacity} />
          {event.visibility === "COLLEGE_ONLY" && (
            <span className="rounded-full bg-ink px-2.5 py-0.5 text-xs font-semibold text-white">Only {event.college.name} students</span>
          )}
        </div>
      </div>
      {event.posterUrl && (
        // eslint-disable-next-line @next/next/no-img-element -- posters come from object storage, already sized
        <img src={event.posterUrl} alt="" className="hidden w-32 shrink-0 rounded-r-[14px] object-cover sm:block" />
      )}
    </Link>
  );
}
