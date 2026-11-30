"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { confirmRegistrationSchema, type ConfirmRegistrationInput, type MyRegistrationView } from "@campuspass/shared";
import { Button, buttonClass, Field, Input, Notice, Select, Spinner } from "@/components/ui";
import { api, ApiError, newIdempotencyKey } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useEvent, useMyRegistration } from "@/lib/queries";

/** Milliseconds until the hold runs out (0 when it has). Re-renders once a second. */
function useCountdown(untilIso: string | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return untilIso ? Math.max(0, Date.parse(untilIso) - now) : 0;
}

export function RegisterForm() {
  const { id: eventId } = useParams<{ id: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const event = useEvent(eventId);
  const mine = useMyRegistration(eventId);
  // Remember the hold we started with, even after its status changes on the server (e.g. it expires).
  const [hold, setHold] = useState<{ id: string; expiresAt: string | null } | null>(null);
  if (!hold && mine.data && mine.data.status !== "CONFIRMED") {
    // "adjusting state while rendering" — React's recommended way to capture data from a query once
    setHold({ id: mine.data.id, expiresAt: mine.data.status === "HELD" ? mine.data.holdExpiresAt : null });
  }
  const holdExpiresAt = hold?.expiresAt ?? null;
  // One key per form: a double-click or network retry sends the same key → registered once.
  const [idempotencyKey] = useState(newIdempotencyKey);

  const left = useCountdown(holdExpiresAt);
  // No active hold (it ran out before this page opened) counts as expired too.
  const expired = holdExpiresAt === null || left === 0;

  const form = useForm<ConfirmRegistrationInput>({
    resolver: zodResolver(confirmRegistrationSchema),
    defaultValues: { fullName: user?.name ?? "", phone: "", department: "", yearOfStudy: "" as unknown as number },
  });

  const confirm = useMutation({
    mutationFn: (values: ConfirmRegistrationInput) =>
      api<MyRegistrationView>(`/holds/${hold?.id}/confirm`, {
        method: "POST",
        body: values,
        headers: { "Idempotency-Key": idempotencyKey },
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries();
      router.push("/my-tickets?registered=1");
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        for (const [path, message] of Object.entries(err.fieldErrors)) {
          form.setError(path as keyof ConfirmRegistrationInput, { message });
        }
      }
    },
  });

  const release = useMutation({
    mutationFn: () => api(`/holds/${hold?.id}`, { method: "DELETE" }),
    onSettled: async () => {
      await queryClient.invalidateQueries();
      router.push(`/events/${eventId}`);
    },
  });

  if (event.isPending || mine.isPending) return <Spinner />;
  if (event.isError) return <Notice tone="error">{event.error.message}</Notice>;

  if (mine.data?.status === "CONFIRMED" && !confirm.isSuccess) {
    return (
      <div className="space-y-4">
        <Notice tone="success">You&apos;re already registered for {event.data.title}.</Notice>
        <Link href="/my-tickets" className={buttonClass()}>
          Show my ticket
        </Link>
      </div>
    );
  }
  if (!hold) {
    return (
      <div className="space-y-4">
        <Notice>You don&apos;t have a seat on hold for this event.</Notice>
        <Link href={`/events/${eventId}`} className={buttonClass({ variant: "outline" })}>
          Back to the event
        </Link>
      </div>
    );
  }

  const mm = String(Math.floor(left / 60_000)).padStart(2, "0");
  const ss = String(Math.floor((left % 60_000) / 1000)).padStart(2, "0");

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <p className="text-ink-soft">Registering for</p>
        <h1 className="text-3xl font-extrabold">{event.data.title}</h1>
      </div>

      <div
        className={
          expired
            ? "rounded-xl border border-rust/30 bg-rust-wash p-4"
            : "flex items-center justify-between gap-4 rounded-xl bg-ink p-4 text-white"
        }
        role="timer"
        aria-live="off"
      >
        {expired ? (
          <p className="text-rust">
            Your 10-minute hold has ended and the seat went back to the pool. You can still submit — if a seat is free, it&apos;s yours.
          </p>
        ) : (
          <>
            <p className="text-[15px]">Your seat is held while you fill this in.</p>
            <p className="font-display text-3xl font-extrabold tabular-nums text-marigold" aria-label={`${mm} minutes ${ss} seconds left`}>
              {mm}:{ss}
            </p>
          </>
        )}
      </div>

      <form className="space-y-5" noValidate onSubmit={form.handleSubmit((v) => confirm.mutate(v))}>
        {confirm.isError && !Object.keys((confirm.error as ApiError).fieldErrors ?? {}).length && (
          <Notice tone="error">{confirm.error.message}</Notice>
        )}
        <Field label="Full name" htmlFor="fullName" error={form.formState.errors.fullName?.message} hint="As it should appear on your ticket">
          <Input id="fullName" autoComplete="name" aria-invalid={!!form.formState.errors.fullName} {...form.register("fullName")} />
        </Field>
        <Field label="Phone number" htmlFor="phone" error={form.formState.errors.phone?.message}>
          <Input id="phone" type="tel" autoComplete="tel" placeholder="98765 43210" aria-invalid={!!form.formState.errors.phone} {...form.register("phone")} />
        </Field>
        <div className="grid gap-5 sm:grid-cols-[1fr_160px]">
          <Field label="Department" htmlFor="department" error={form.formState.errors.department?.message}>
            <Input id="department" placeholder="Computer Science" aria-invalid={!!form.formState.errors.department} {...form.register("department")} />
          </Field>
          <Field label="Year of study" htmlFor="yearOfStudy" error={form.formState.errors.yearOfStudy?.message}>
            <Select id="yearOfStudy" aria-invalid={!!form.formState.errors.yearOfStudy} {...form.register("yearOfStudy")}>
              <option value="">Choose</option>
              {[1, 2, 3, 4, 5, 6].map((y) => (
                <option key={y} value={y}>
                  Year {y}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <p className="text-sm text-ink-soft">Your ticket will be emailed to {user?.email}.</p>
        <div className="flex flex-wrap gap-3 pt-2">
          <Button type="submit" variant="accent" size="lg" loading={confirm.isPending}>
            Confirm registration
          </Button>
          {!expired && (
            <Button type="button" variant="ghost" size="lg" loading={release.isPending} onClick={() => release.mutate()}>
              Cancel and release seat
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}
