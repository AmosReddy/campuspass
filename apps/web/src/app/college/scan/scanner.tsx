"use client";

import { useMutation } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import type { CheckinResult } from "@campuspass/shared";
import { Button, Field, Input, Notice, cn } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { fullDate } from "@/lib/format";

type Outcome =
  | { kind: "ok"; result: CheckinResult }
  | { kind: "fail"; title: string; detail?: string };

function describeFailure(err: unknown): Outcome {
  if (!(err instanceof ApiError)) return { kind: "fail", title: "Couldn't check this ticket", detail: String(err) };
  const d = (err.details ?? {}) as Record<string, string | null>;
  switch (err.code) {
    case "TICKET_ALREADY_USED":
      return {
        kind: "fail",
        title: "Already verified",
        detail: `${d.attendeeName ?? "This ticket"} was already scanned at ${d.checkedInAt ? fullDate(d.checkedInAt) : "an earlier time"}.`,
      };
    case "TICKET_WRONG_EVENT":
      return { kind: "fail", title: "Different event", detail: `This ticket is for "${d.eventTitle ?? "another event"}". Don't admit here.` };
    case "TICKET_WRONG_COLLEGE":
      return { kind: "fail", title: "Not your event", detail: `This ticket is for ${d.eventTitle ?? "an event"} at ${d.collegeName ?? "another college"}.` };
    case "TICKET_CANCELLED":
      return { kind: "fail", title: "Registration cancelled", detail: "Don't admit. The student cancelled or the event was cancelled." };
    case "CHECKIN_NOT_OPEN":
      return { kind: "fail", title: "Check-in isn't open", detail: `It opens 2 hours before ${d.eventTitle ?? "the event"} starts.` };
    case "TICKET_INVALID":
      return { kind: "fail", title: "Not a valid ticket", detail: "This QR code wasn't issued by CampusPass, or it was replaced by a newer ticket." };
    default:
      return { kind: "fail", title: "Couldn't check this ticket", detail: err.message };
  }
}

/**
 * Camera QR scanner with a paste-the-code fallback.
 * With `eventId` (opened from an event's page) only that event's tickets are accepted.
 */
export function Scanner({ eventId }: { eventId?: string } = {}) {
  const video = useRef<HTMLVideoElement>(null);
  const [camera, setCamera] = useState<"off" | "starting" | "on" | "error">("off");
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [manual, setManual] = useState("");
  // ignore the same code for a few seconds — the camera sees it many times per second
  const lastScan = useRef<{ token: string; at: number } | null>(null);

  const checkin = useMutation({
    mutationFn: (token: string) =>
      api<CheckinResult>(eventId ? `/college/events/${eventId}/checkin` : "/college/checkin", { method: "POST", body: { token } }),
    onSuccess: (result) => setOutcome({ kind: "ok", result }),
    onError: (err) => setOutcome(describeFailure(err)),
  });
  const submit = checkin.mutate;

  const onCode = useCallback(
    (token: string) => {
      const now = Date.now();
      if (lastScan.current && lastScan.current.token === token && now - lastScan.current.at < 4000) return;
      lastScan.current = { token, at: now };
      submit(token);
    },
    [submit],
  );

  useEffect(() => {
    if (camera !== "starting") return;
    let stop: (() => void) | undefined;
    let cancelled = false;
    (async () => {
      try {
        // loaded only when the camera is switched on — keeps it out of every other page
        const { BrowserQRCodeReader } = await import("@zxing/browser");
        const reader = new BrowserQRCodeReader(undefined, { delayBetweenScanAttempts: 150 });
        const controls = await reader.decodeFromConstraints(
          { video: { facingMode: "environment" } },
          video.current!,
          (result) => {
            if (result) onCode(result.getText());
          },
        );
        if (cancelled) controls.stop();
        else {
          stop = () => controls.stop();
          setCamera("on");
        }
      } catch (err) {
        setCamera("error");
        setCameraError(
          err instanceof DOMException && err.name === "NotAllowedError"
            ? "Camera permission was denied. Allow camera access in your browser settings, or paste the code below."
            : "Couldn't start the camera on this device. Paste the ticket code below instead.",
        );
      }
    })();
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [camera, onCode]);

  return (
    <div className="space-y-6">
      <div className="overflow-hidden rounded-xl bg-ink">
        <video ref={video} className={cn("aspect-square w-full object-cover", camera !== "on" && "hidden")} muted playsInline />
        {camera !== "on" && (
          <div className="flex aspect-square flex-col items-center justify-center gap-4 p-6 text-center text-white">
            <p className="max-w-xs text-white/80">Point the camera at the QR code on the student&apos;s phone or email.</p>
            <Button variant="accent" size="lg" loading={camera === "starting"} onClick={() => setCamera("starting")}>
              Start camera
            </Button>
          </div>
        )}
      </div>
      {camera === "on" && (
        <Button variant="ghost" onClick={() => setCamera("off")}>
          Stop camera
        </Button>
      )}
      {cameraError && <Notice tone="error">{cameraError}</Notice>}

      <div aria-live="assertive">
        {checkin.isPending ? (
          <div className="rounded-xl border border-line bg-card p-6 text-ink-soft">Checking ticket…</div>
        ) : outcome?.kind === "ok" ? (
          <div className="rounded-xl bg-teal p-6 text-white">
            <p className="font-display text-3xl font-extrabold">Student verified</p>
            <p className="mt-1 text-xl font-semibold">{outcome.result.attendeeName}</p>
            <p className="mt-1 text-white/85">{outcome.result.eventTitle}</p>
          </div>
        ) : outcome?.kind === "fail" ? (
          <div className="rounded-xl bg-rust p-6 text-white">
            <p className="font-display text-3xl font-extrabold">{outcome.title}</p>
            {outcome.detail && <p className="mt-2 text-white/90">{outcome.detail}</p>}
          </div>
        ) : null}
      </div>

      <form
        className="space-y-3 border-t border-line pt-6"
        onSubmit={(e) => {
          e.preventDefault();
          if (manual.trim()) {
            lastScan.current = null;
            submit(manual.trim());
          }
        }}
      >
        <Field label="No camera? Paste the ticket code" htmlFor="manual-code">
          <Input id="manual-code" value={manual} onChange={(e) => setManual(e.target.value)} placeholder="eyJhbGciOi…" autoComplete="off" />
        </Field>
        <Button type="submit" variant="outline" disabled={!manual.trim()}>
          Check ticket
        </Button>
      </form>
    </div>
  );
}
