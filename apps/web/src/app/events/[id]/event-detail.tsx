"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import type { EventDetail, HoldView, MyRegistrationView } from "@campuspass/shared";
import { DateStub, SeatsLeft } from "@/components/event-card";
import { Button, buttonClass, Notice, Spinner } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { categoryLabel, fullDate, timeRange } from "@/lib/format";
import { useEvent, useMyRegistration } from "@/lib/queries";

export function EventDetailView() {
  const { id } = useParams<{ id: string }>();
  const event = useEvent(id);

  if (event.isPending) return <Spinner label="Loading event" />;
  if (event.isError) {
    const notFound = event.error instanceof ApiError && event.error.status === 404;
    return (
      <div className="space-y-4">
        <Notice tone="error">
          {notFound
            ? "This event doesn't exist, or it's only open to students of another college."
            : event.error.message}
        </Notice>
        <Link href="/" className={buttonClass({ variant: "outline" })}>
          Back to events
        </Link>
      </div>
    );
  }
  const e = event.data;

  return (
    <article className="grid gap-10 lg:grid-cols-[1fr_360px]">
      <div className="min-w-0 space-y-6">
        <Link href="/" className="text-sm font-semibold text-ink-soft hover:text-ink">
          ← All events
        </Link>
        <div className="space-y-3">
          <p className="text-ink-soft">
            {e.category !== "OTHER" && <>{categoryLabel[e.category]} at </>}
            <strong className="text-ink">{e.college.name}</strong>
            {e.college.city ? `, ${e.college.city}` : ""}
          </p>
          <h1 className="text-4xl font-extrabold sm:text-5xl">{e.title}</h1>
          {e.tags.length > 0 && (
            <ul className="flex flex-wrap gap-2" aria-label="Tags">
              {e.tags.map((t) => (
                <li key={t} className="rounded-full border border-line bg-card px-3 py-0.5 text-sm text-ink-soft">
                  {t}
                </li>
              ))}
            </ul>
          )}
        </div>
        {e.posterUrl && (
          // eslint-disable-next-line @next/next/no-img-element -- poster from object storage
          <img src={e.posterUrl} alt={`Poster for ${e.title}`} className="max-h-[480px] w-full rounded-xl border border-line object-cover" />
        )}
        <div className="max-w-[68ch] whitespace-pre-line text-[17px] leading-relaxed">{e.description}</div>
      </div>

      <aside className="lg:pt-10">
        <div className="ticket-across sticky top-6 flex flex-col shadow-[0_1px_0_var(--color-line)]" style={{ ["--notch-at" as string]: "121px" }}>
          <div className="flex h-[120px] items-center gap-2 border-b-2 border-dashed border-line px-2">
            <DateStub iso={e.startsAt} className="py-2" />
            <div className="space-y-1 text-[15px]">
              <p className="font-semibold">{timeRange(e.startsAt, e.endsAt)} IST</p>
              <p className="text-ink-soft">{e.venue}</p>
            </div>
          </div>
          <div className="space-y-4 p-5">
            <div className="flex items-baseline justify-between text-[15px]">
              <SeatsLeft spotsLeft={e.spotsLeft} capacity={e.capacity} />
              <span className="text-ink-soft">{e.capacity} total</span>
            </div>
            {e.visibility === "COLLEGE_ONLY" && (
              <p className="text-sm text-ink-soft">Only for students of {e.college.name}.</p>
            )}
            <RegisterPanel event={e} />
            <p className="text-sm text-ink-soft">Registration closes {fullDate(e.registrationClosesAt)}.</p>
          </div>
        </div>
      </aside>
    </article>
  );
}

function RegisterPanel({ event }: { event: EventDetail }) {
  const { status, isStudent } = useAuth();
  const mine = useMyRegistration(event.id);
  const router = useRouter();
  const queryClient = useQueryClient();

  const hold = useMutation({
    mutationFn: () => api<HoldView>(`/events/${event.id}/holds`, { method: "POST" }),
    onSuccess: (held) => {
      // Put the new hold straight into the cache so the form page doesn't read a stale "no registration".
      queryClient.setQueryData<MyRegistrationView>(["my-registration", event.id], {
        id: held.registrationId,
        eventId: held.eventId,
        status: "HELD",
        holdExpiresAt: held.holdExpiresAt,
      });
      void queryClient.invalidateQueries({ queryKey: ["event", event.id] });
      router.push(`/events/${event.id}/register`);
    },
    onError: (err) => {
      if (err instanceof ApiError && (err.code === "EVENT_FULL" || err.code === "ALREADY_REGISTERED")) {
        void queryClient.invalidateQueries({ queryKey: ["event", event.id] });
        void queryClient.invalidateQueries({ queryKey: ["my-registration", event.id] });
      }
    },
  });

  if (status === "loading") return null;
  if (status === "anonymous") {
    return (
      <Link href={`/auth?next=/events/${event.id}`} className={buttonClass({ variant: "accent", size: "lg", className: "w-full" })}>
        Log in to register
      </Link>
    );
  }
  if (!isStudent) return <Notice>College accounts can&apos;t register for events. Use a student account.</Notice>;
  if (mine.isPending) return <Spinner label="Checking your registration" />;

  const reg: MyRegistrationView | null | undefined = mine.data;
  if (reg?.status === "CONFIRMED") {
    return (
      <div className="space-y-3">
        <Notice tone="success">You&apos;re registered. Your QR ticket is in your email and in My tickets.</Notice>
        <Link href="/my-tickets" className={buttonClass({ variant: "primary", className: "w-full" })}>
          Show my ticket
        </Link>
      </div>
    );
  }
  if (reg?.status === "HELD" && reg.holdExpiresAt) {
    return (
      <Link href={`/events/${event.id}/register`} className={buttonClass({ variant: "accent", size: "lg", className: "w-full" })}>
        Continue registration
      </Link>
    );
  }
  if (!event.registrationOpen) {
    return <Button size="lg" className="w-full" disabled>Registration closed</Button>;
  }
  if (event.spotsLeft === 0) {
    return <Button size="lg" className="w-full" disabled>Event full</Button>;
  }
  return (
    <div className="space-y-3">
      {hold.isError && <Notice tone="error">{hold.error.message}</Notice>}
      <Button variant="accent" size="lg" className="w-full" loading={hold.isPending} onClick={() => hold.mutate()}>
        Register
      </Button>
      <p className="text-sm text-ink-soft">We&apos;ll hold a seat for you for 10 minutes while you fill in your details.</p>
    </div>
  );
}
