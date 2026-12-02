"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useParams } from "next/navigation";
import type { AdminEventView } from "@campuspass/shared";
import { Notice, Spinner } from "@/components/ui";
import { api } from "@/lib/api";
import { fullDate } from "@/lib/format";
import { Scanner } from "../../../scan/scanner";

/** "Scan event attenders": the gate scanner for ONE event — other events' tickets are refused. */
export function EventScanner() {
  const { id } = useParams<{ id: string }>();
  const event = useQuery({ queryKey: ["college-event", id], queryFn: () => api<AdminEventView>(`/college/events/${id}`) });

  if (event.isPending) return <Spinner />;
  if (event.isError) return <Notice tone="error">{event.error.message}</Notice>;
  const e = event.data;

  return (
    <>
      <div className="space-y-2">
        <Link href={`/college/events/${e.id}`} className="text-sm font-semibold text-ink-soft hover:text-ink">
          ← {e.title}
        </Link>
        <h1 className="text-3xl font-extrabold sm:text-4xl">Scan event attenders</h1>
        <p className="text-ink-soft">
          {e.title}, {fullDate(e.startsAt)}. Only tickets for this event are accepted.
        </p>
      </div>
      {e.status !== "PUBLISHED" && <Notice tone="error">This event isn&apos;t published, so there are no tickets to scan.</Notice>}
      <Scanner eventId={e.id} />
    </>
  );
}
