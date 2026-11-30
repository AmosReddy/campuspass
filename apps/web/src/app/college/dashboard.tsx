"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import type { AdminEventView } from "@campuspass/shared";
import { buttonClass, cn, Notice, Spinner } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { fullDate } from "@/lib/format";

const statusStyle: Record<string, string> = {
  DRAFT: "bg-marigold-wash text-ink",
  PUBLISHED: "bg-teal-wash text-teal",
  CANCELLED: "bg-rust-wash text-rust",
};
const statusLabel: Record<string, string> = { DRAFT: "Draft", PUBLISHED: "Published", CANCELLED: "Cancelled" };

export function CollegeDashboard() {
  const { user } = useAuth();
  const events = useQuery({ queryKey: ["college-events"], queryFn: () => api<AdminEventView[]>("/college/events") });

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-ink-soft">{user?.college?.name}</p>
          <h1 className="text-4xl font-extrabold">Your events</h1>
        </div>
        <div className="flex gap-3">
          <Link href="/college/scan" className={buttonClass({ variant: "outline" })}>
            Scan tickets
          </Link>
          <Link href="/college/events/new" className={buttonClass({ variant: "accent" })}>
            Create event
          </Link>
        </div>
      </div>

      {events.isPending ? (
        <Spinner label="Loading your events" />
      ) : events.isError ? (
        <Notice tone="error">{events.error.message}</Notice>
      ) : events.data.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line px-6 py-12 text-center">
          <p className="font-display text-2xl font-bold">No events yet</p>
          <p className="mt-2 text-ink-soft">Create your first event. It stays a draft until you publish it.</p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-line bg-card">
          <table className="w-full min-w-[640px] text-left text-[15px]">
            <thead className="border-b border-line text-sm text-ink-soft">
              <tr>
                <th className="px-5 py-3 font-semibold">Event</th>
                <th className="px-5 py-3 font-semibold">Starts</th>
                <th className="px-5 py-3 font-semibold">Seats taken</th>
                <th className="px-5 py-3 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {events.data.map((e) => (
                <tr key={e.id} className="hover:bg-paper">
                  <td className="px-5 py-3.5">
                    <Link href={`/college/events/${e.id}`} className="font-semibold hover:underline">
                      {e.title}
                    </Link>
                    {e.visibility === "COLLEGE_ONLY" && <span className="ml-2 text-sm text-ink-soft">(college only)</span>}
                  </td>
                  <td className="px-5 py-3.5 text-ink-soft">{fullDate(e.startsAt)}</td>
                  <td className="px-5 py-3.5 tabular-nums">
                    {e.reserved} / {e.capacity}
                  </td>
                  <td className="px-5 py-3.5">
                    <span className={cn("rounded-full px-2.5 py-0.5 text-sm font-semibold", statusStyle[e.status])}>
                      {statusLabel[e.status]}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
