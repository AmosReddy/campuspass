"use client";

import { useQuery } from "@tanstack/react-query";
import type { EventSummary, Page } from "@campuspass/shared";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { EventCard } from "./event-card";
import { Notice, Spinner } from "./ui";

/**
 * Upcoming events of one college. The API decides visibility: college-only events appear only for
 * that college's verified students.
 */
export function CollegeEvents({ collegeId, collegeName }: { collegeId: string; collegeName: string }) {
  const { status, user } = useAuth();
  const events = useQuery({
    queryKey: ["events", { collegeId, viewer: user?.id ?? null }],
    enabled: status !== "loading",
    queryFn: () => api<Page<EventSummary>>(`/events?collegeId=${collegeId}&limit=50`),
  });

  if (events.isPending) return <Spinner label="Loading events" />;
  if (events.isError) return <Notice tone="error">{events.error.message}</Notice>;
  if (events.data.items.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-line px-6 py-10 text-center">
        <p className="font-display text-xl font-bold">No upcoming events at {collegeName} yet</p>
        <p className="mt-1 text-ink-soft">New events show up here as soon as the college posts them.</p>
      </div>
    );
  }
  return (
    <ul className="grid gap-5 lg:grid-cols-2">
      {events.data.items.map((e) => (
        <li key={e.id}>
          <EventCard event={e} />
        </li>
      ))}
    </ul>
  );
}
