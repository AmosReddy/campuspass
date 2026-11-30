"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import type { TicketView } from "@campuspass/shared";
import { DateStub } from "@/components/event-card";
import { Button, buttonClass, cn, Notice, Spinner } from "@/components/ui";
import { api } from "@/lib/api";
import { fullDate, timeRange } from "@/lib/format";

export function TicketList() {
  const params = useSearchParams();
  const tickets = useQuery({ queryKey: ["my-tickets"], queryFn: () => api<{ items: TicketView[] }>("/me/tickets") });
  const [now] = useState(() => Date.now());

  if (tickets.isPending) return <Spinner label="Loading tickets" />;
  if (tickets.isError) return <Notice tone="error">{tickets.error.message}</Notice>;

  const items = tickets.data.items;
  const upcoming = items.filter((t) => t.status === "CONFIRMED" && Date.parse(t.event.endsAt) > now);
  const past = items.filter((t) => !(t.status === "CONFIRMED" && Date.parse(t.event.endsAt) > now));

  return (
    <div className="space-y-10">
      {params.get("registered") && (
        <Notice tone="success">You&apos;re registered. We&apos;ve also emailed this ticket to you.</Notice>
      )}
      {upcoming.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line px-6 py-12 text-center">
          <p className="font-display text-2xl font-bold">No upcoming tickets</p>
          <p className="mt-2 text-ink-soft">Find an event and register — your QR ticket will show up here.</p>
          <Link href="/" className={buttonClass({ variant: "accent", className: "mt-5" })}>
            Browse events
          </Link>
        </div>
      ) : (
        <ul className="space-y-6">
          {upcoming.map((t) => (
            <li key={t.registrationId}>
              <Ticket ticket={t} />
            </li>
          ))}
        </ul>
      )}
      {past.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-2xl font-bold">Past and cancelled</h2>
          <ul className="divide-y divide-line rounded-xl border border-line bg-card">
            {past.map((t) => (
              <li key={t.registrationId} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
                <Link href={`/events/${t.event.id}`} className="font-semibold hover:underline">
                  {t.event.title}
                </Link>
                <span className="text-sm text-ink-soft">
                  {t.status === "CANCELLED" ? "Cancelled" : t.checkedInAt ? `Attended, checked in ${fullDate(t.checkedInAt)}` : "Ended"}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** A full ticket stub: event details | perforation | QR code. */
function Ticket({ ticket: t }: { ticket: TicketView }) {
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const cancel = useMutation({
    mutationFn: () => api(`/registrations/${t.registrationId}/cancel`, { method: "POST" }),
    onSuccess: () => queryClient.invalidateQueries(),
  });

  return (
    <article
      className="ticket flex flex-col shadow-[0_1px_0_var(--color-line)] max-md:[-webkit-mask:none] max-md:[mask:none] md:flex-row"
      style={{ ["--notch-at" as string]: "calc(100% - 248px)" }}
      aria-label={`Ticket for ${t.event.title}`}
    >
      <div className="flex min-w-0 flex-1">
        <DateStub iso={t.event.startsAt} />
        <div className="min-w-0 flex-1 space-y-2 border-l border-line px-5 py-5">
          <p className="text-sm text-ink-soft">{t.event.college.name}</p>
          <h2 className="text-2xl font-bold">
            <Link href={`/events/${t.event.id}`} className="hover:underline">
              {t.event.title}
            </Link>
          </h2>
          <p className="text-[15px]">
            {timeRange(t.event.startsAt, t.event.endsAt)} IST, {t.event.venue}
          </p>
          <p className="text-[15px] text-ink-soft">
            Admits <strong className="text-ink">{t.attendee.fullName}</strong>
          </p>
          <div className="pt-2">
            {t.checkedInAt ? (
              <span className="rounded-full bg-teal-wash px-3 py-1 text-sm font-semibold text-teal">
                Checked in {fullDate(t.checkedInAt)}
              </span>
            ) : confirming ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm">Give up your seat?</span>
                <Button size="sm" variant="danger" loading={cancel.isPending} onClick={() => cancel.mutate()}>
                  Yes, cancel registration
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>
                  Keep it
                </Button>
              </div>
            ) : (
              <Button size="sm" variant="ghost" onClick={() => setConfirming(true)}>
                Cancel registration
              </Button>
            )}
            {cancel.isError && <p className="mt-2 text-sm text-rust">{cancel.error.message}</p>}
          </div>
        </div>
      </div>
      <div
        className={cn(
          "flex flex-col items-center justify-center gap-2 border-t-2 border-dashed border-line p-5 md:w-[248px] md:border-t-0 md:border-l-2",
        )}
      >
        {t.qrImage && (
          // eslint-disable-next-line @next/next/no-img-element -- data: URL generated by the API
          <img src={t.qrImage} alt="Entry QR code" width={200} height={200} className="size-[200px] [image-rendering:pixelated]" />
        )}
        <p className="text-center text-xs text-ink-soft">Show at the entrance. Scans once.</p>
      </div>
    </article>
  );
}
