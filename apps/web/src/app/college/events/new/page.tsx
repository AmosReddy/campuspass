"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useRef } from "react";
import type { AdminEventView } from "@campuspass/shared";
import { RequireRole } from "@/components/require-role";
import { api, newIdempotencyKey } from "@/lib/api";
import { EventForm, type EventPayload } from "../../event-form";

interface PostInput {
  payload: EventPayload;
  publish: boolean;
  poster: File | null;
}

export default function NewEventPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  // One key per form, created on the first click (not during rendering — Next prerenders this page).
  // Every repeat click reuses it, so a double-click on "Post" can't create two events.
  const idempotencyKey = useRef<string | null>(null);

  const post = useMutation({
    mutationFn: async ({ payload, publish, poster }: PostInput) => {
      idempotencyKey.current ??= newIdempotencyKey();
      const event = await api<AdminEventView>("/college/events", {
        method: "POST",
        body: { ...payload, publish },
        headers: { "Idempotency-Key": idempotencyKey.current },
      });
      // The poster is uploaded after the event exists. If that fails, the event is still saved.
      let posterFailed = false;
      if (poster) {
        const form = new FormData();
        form.append("poster", poster);
        await api(`/college/events/${event.id}/poster`, { method: "POST", form }).catch(() => (posterFailed = true));
      }
      return { event, posterFailed };
    },
    onSuccess: async ({ event, posterFailed }, { publish }) => {
      await queryClient.invalidateQueries();
      if (posterFailed) router.push(`/college/events/${event.id}?posterFailed=1`);
      else router.push(publish ? `/college?posted=${event.id}` : `/college/events/${event.id}`);
    },
  });

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <h1 className="text-4xl font-extrabold">Post a new event</h1>
      <RequireRole role="COLLEGE_ADMIN">
        <EventForm
          mode="create"
          pending={post.isPending ? (post.variables?.publish ? "post" : "draft") : null}
          error={post.error}
          onSubmit={(payload, publish, poster) => post.mutate({ payload, publish, poster })}
        />
      </RequireRole>
    </div>
  );
}
