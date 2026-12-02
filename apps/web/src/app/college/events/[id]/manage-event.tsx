"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useRef, useState } from "react";
import {
  POSTER_ALLOWED_TYPES,
  POSTER_MAX_BYTES,
  type AdminEventView,
  type RegistrantView,
  type RegistrationStats,
} from "@campuspass/shared";
import { Button, buttonClass, cn, Notice, Spinner } from "@/components/ui";
import { api } from "@/lib/api";
import { fullDate } from "@/lib/format";
import { EventForm, type EventPayload } from "../../event-form";

type Tab = "registrations" | "edit";

export function ManageEvent() {
  const { id } = useParams<{ id: string }>();
  const params = useSearchParams();
  const queryClient = useQueryClient();
  const posterFailed = !!params.get("posterFailed");
  const [tab, setTab] = useState<Tab>(posterFailed ? "edit" : "registrations");
  const event = useQuery({ queryKey: ["college-event", id], queryFn: () => api<AdminEventView>(`/college/events/${id}`) });

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["college-event", id] }),
      queryClient.invalidateQueries({ queryKey: ["college-events"] }),
      queryClient.invalidateQueries({ queryKey: ["events"] }),
    ]);

  const publish = useMutation({
    mutationFn: () => api<AdminEventView>(`/college/events/${id}/publish`, { method: "POST" }),
    onSuccess: refresh,
  });
  const cancel = useMutation({
    mutationFn: () => api<AdminEventView>(`/college/events/${id}/cancel`, { method: "POST" }),
    onSuccess: refresh,
  });
  const update = useMutation({
    mutationFn: (payload: EventPayload) => api<AdminEventView>(`/college/events/${id}`, { method: "PATCH", body: payload }),
    onSuccess: refresh,
  });
  const [confirmCancel, setConfirmCancel] = useState(false);

  if (event.isPending) return <Spinner label="Loading event" />;
  if (event.isError) return <Notice tone="error">{event.error.message}</Notice>;
  const e = event.data;

  return (
    <div className="space-y-8">
      <div className="space-y-3">
        <Link href="/college" className="text-sm font-semibold text-ink-soft hover:text-ink">
          ← Your events
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-4xl font-extrabold">{e.title}</h1>
            <p className="text-ink-soft">
              {fullDate(e.startsAt)}, {e.venue}
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            {e.status === "DRAFT" && (
              <Button variant="accent" loading={publish.isPending} onClick={() => publish.mutate()}>
                Publish event
              </Button>
            )}
            {e.status === "PUBLISHED" && (
              <Link href={`/college/events/${e.id}/scan`} className={buttonClass({ variant: "accent" })}>
                Scan event attenders
              </Link>
            )}
            {e.status === "PUBLISHED" && (
              <Link href={`/events/${e.id}`} className={buttonClass({ variant: "outline" })}>
                View public page
              </Link>
            )}
            {e.status !== "CANCELLED" &&
              (confirmCancel ? (
                <span className="flex items-center gap-2">
                  <Button variant="danger" loading={cancel.isPending} onClick={() => cancel.mutate()}>
                    Yes, cancel event
                  </Button>
                  <Button variant="ghost" onClick={() => setConfirmCancel(false)}>
                    Keep it
                  </Button>
                </span>
              ) : (
                <Button variant="ghost" onClick={() => setConfirmCancel(true)}>
                  Cancel event
                </Button>
              ))}
          </div>
        </div>
        {e.status === "DRAFT" && <Notice>This event is a draft. Students can&apos;t see it until you publish it.</Notice>}
        {e.status === "CANCELLED" && <Notice tone="error">This event is cancelled. Tickets for it no longer scan.</Notice>}
        {publish.isError && <Notice tone="error">{publish.error.message}</Notice>}
        {posterFailed && !e.posterUrl && (
          <Notice tone="error">The event was saved, but the poster didn&apos;t upload. Try again below.</Notice>
        )}
        {update.isSuccess && tab === "edit" && <Notice tone="success">Changes saved.</Notice>}
      </div>

      <div role="tablist" aria-label="Event sections" className="flex gap-1 border-b border-line">
        {(["registrations", "edit"] as const).map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={cn(
              "-mb-px border-b-[3px] px-4 py-2.5 font-semibold",
              tab === t ? "border-marigold text-ink" : "border-transparent text-ink-soft hover:text-ink",
            )}
          >
            {t === "registrations" ? "Registrations" : "Details and poster"}
          </button>
        ))}
      </div>

      {tab === "registrations" ? (
        <Registrations eventId={id} capacity={e.capacity} />
      ) : (
        <div className="grid gap-10 lg:grid-cols-[1fr_300px]">
          <EventForm
            key={e.updatedAt}
            mode="edit"
            event={e}
            pending={update.isPending}
            error={update.error}
            onSubmit={(p) => update.mutate(p)}
          />
          <PosterUpload event={e} onUploaded={refresh} />
        </div>
      )}
    </div>
  );
}

function PosterUpload({ event, onUploaded }: { event: AdminEventView; onUploaded: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const upload = useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append("poster", file);
      return api<AdminEventView>(`/college/events/${event.id}/poster`, { method: "POST", form });
    },
    onSuccess: onUploaded,
  });

  return (
    <div className="space-y-3">
      <h2 className="font-display text-lg font-bold">Poster</h2>
      {event.posterUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- poster from object storage
        <img src={event.posterUrl} alt="Current poster" className="w-full rounded-lg border border-line object-cover" />
      ) : (
        <div className="flex aspect-[4/5] items-center justify-center rounded-lg border-2 border-dashed border-line text-sm text-ink-soft">
          No poster yet
        </div>
      )}
      <input
        ref={input}
        type="file"
        accept={POSTER_ALLOWED_TYPES.join(",")}
        className="sr-only"
        id="poster"
        onChange={(ev) => {
          const file = ev.target.files?.[0];
          ev.target.value = "";
          if (!file) return;
          if (file.size > POSTER_MAX_BYTES) return setLocalError("Poster must be at most 2 MB.");
          setLocalError(null);
          upload.mutate(file);
        }}
      />
      <Button variant="outline" className="w-full" loading={upload.isPending} onClick={() => input.current?.click()}>
        {event.posterUrl ? "Replace poster" : "Upload poster"}
      </Button>
      <p className="text-sm text-ink-soft">JPG, PNG or WebP, up to 2 MB.</p>
      {(localError || upload.isError) && <p className="text-sm text-rust">{localError ?? upload.error?.message}</p>}
    </div>
  );
}

function Registrations({ eventId, capacity }: { eventId: string; capacity: number }) {
  const regs = useQuery({
    queryKey: ["college-registrations", eventId],
    queryFn: () => api<{ stats: RegistrationStats; items: RegistrantView[] }>(`/college/events/${eventId}/registrations`),
    refetchInterval: 15_000,
  });
  if (regs.isPending) return <Spinner label="Loading registrations" />;
  if (regs.isError) return <Notice tone="error">{regs.error.message}</Notice>;
  const { stats, items } = regs.data;

  return (
    <div className="space-y-6">
      <dl className="flex flex-wrap gap-x-10 gap-y-3">
        {[
          ["Registered", `${stats.confirmed} of ${capacity}`],
          ["Checked in", String(stats.checkedIn)],
          ["Filling the form now", String(stats.held)],
          ["Cancelled", String(stats.cancelled)],
        ].map(([label, value]) => (
          <div key={label}>
            <dt className="text-sm text-ink-soft">{label}</dt>
            <dd className="font-display text-3xl font-extrabold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {items.length === 0 ? (
        <p className="text-ink-soft">No registrations yet.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-line bg-card">
          <table className="w-full min-w-[640px] text-left text-[15px]">
            <thead className="border-b border-line text-sm text-ink-soft">
              <tr>
                {["Name", "College", "Email", "Phone", "Status"].map((h) => (
                  <th key={h} className="px-4 py-3 font-semibold">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {items.map((r) => (
                <tr key={r.registrationId}>
                  <td className="px-4 py-3 font-semibold">{r.fullName}</td>
                  <td className="px-4 py-3 text-ink-soft">{r.collegeName ?? "—"}</td>
                  <td className="px-4 py-3">{r.email}</td>
                  <td className="px-4 py-3 tabular-nums">{r.phone}</td>
                  <td className="px-4 py-3">
                    {r.status === "CANCELLED" ? (
                      <span className="text-rust">Cancelled</span>
                    ) : r.checkedInAt ? (
                      <span className="font-semibold text-teal">Checked in</span>
                    ) : (
                      <span>Registered</span>
                    )}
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
