"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import type { AdminEventView, CreateEventInput } from "@campuspass/shared";
import { RequireRole } from "@/components/require-role";
import { api } from "@/lib/api";
import { EventForm } from "../../event-form";

export default function NewEventPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const create = useMutation({
    mutationFn: (payload: CreateEventInput) => api<AdminEventView>("/college/events", { method: "POST", body: payload }),
    onSuccess: async (event) => {
      await queryClient.invalidateQueries({ queryKey: ["college-events"] });
      router.push(`/college/events/${event.id}?created=1`);
    },
  });

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <div className="space-y-2">
        <h1 className="text-4xl font-extrabold">Create an event</h1>
        <p className="text-ink-soft">It&apos;s saved as a draft. Add a poster and publish it when you&apos;re ready.</p>
      </div>
      <RequireRole role="COLLEGE_ADMIN">
        <EventForm submitLabel="Save draft" pending={create.isPending} error={create.error} onSubmit={(p) => create.mutate(p)} />
      </RequireRole>
    </div>
  );
}
