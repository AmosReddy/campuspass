"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { AdminEventView } from "@campuspass/shared";
import { EventCard } from "@/components/event-card";
import { cn, Notice, Spinner } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";

const badge: Record<string, { label: string; className: string } | undefined> = {
  DRAFT: { label: "Draft", className: "bg-marigold-wash text-ink" },
  CANCELLED: { label: "Cancelled", className: "bg-rust-wash text-rust" },
};

/** Institute admin home: their college's events + a "+" button to post a new one. */
export function CollegeDashboard() {
  const { user } = useAuth();
  const params = useSearchParams();
  const events = useQuery({ queryKey: ["college-events"], queryFn: () => api<AdminEventView[]>("/college/events") });

  const now = events.dataUpdatedAt;
  const all = events.data ?? [];
  const upcoming = all.filter((e) => Date.parse(e.endsAt) > now).sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  const past = all.filter((e) => Date.parse(e.endsAt) <= now);

  return (
    <div className="space-y-8 pb-24">
      <div className="space-y-1">
        <p className="text-ink-soft">Your college</p>
        <h1 className="text-4xl font-extrabold">{user?.college?.name ?? "Your events"}</h1>
      </div>

      {params.get("posted") && <Notice tone="success">Event posted. Students can see it and register now.</Notice>}

      {events.isPending ? (
        <Spinner label="Loading your events" />
      ) : events.isError ? (
        <Notice tone="error">{events.error.message}</Notice>
      ) : all.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line px-6 py-12 text-center">
          <p className="font-display text-2xl font-bold">No events yet</p>
          <p className="mt-2 text-ink-soft">Tap the + button to post your first event.</p>
        </div>
      ) : (
        <>
          <section aria-label="Upcoming events" className="space-y-4">
            <h2 className="text-2xl font-bold">Upcoming</h2>
            {upcoming.length === 0 ? (
              <p className="text-ink-soft">No upcoming events.</p>
            ) : (
              <ul className="grid gap-5 lg:grid-cols-2">
                {upcoming.map((e) => (
                  <li key={e.id}>
                    <EventCard event={e} href={`/college/events/${e.id}`} badge={<StatusBadge status={e.status} />} />
                  </li>
                ))}
              </ul>
            )}
          </section>
          {past.length > 0 && (
            <section aria-label="Past events" className="space-y-4">
              <h2 className="text-2xl font-bold">Past</h2>
              <ul className="divide-y divide-line rounded-xl border border-line bg-card">
                {past.map((e) => (
                  <li key={e.id}>
                    <Link href={`/college/events/${e.id}`} className="flex justify-between gap-3 px-5 py-3 hover:bg-paper">
                      <span className="font-semibold">{e.title}</span>
                      <span className="text-sm text-ink-soft">{e.reserved} registered</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      {/* The "+" button: always reachable, bottom-right */}
      <Link
        href="/college/events/new"
        aria-label="Post a new event"
        title="Post a new event"
        className="fixed right-6 bottom-6 flex size-16 items-center justify-center rounded-full bg-marigold text-4xl leading-none font-bold text-ink shadow-[0_6px_20px_rgb(20_33_61/0.25)] hover:bg-marigold-deep hover:text-white sm:right-10 sm:bottom-10"
      >
        <span aria-hidden className="-mt-1">
          +
        </span>
      </Link>
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const b = badge[status];
  return b ? <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", b.className)}>{b.label}</span> : null;
}
