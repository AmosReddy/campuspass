"use client";

import { useQuery } from "@tanstack/react-query";
import type { EventDetail, MyRegistrationView } from "@campuspass/shared";
import { api } from "./api";
import { useAuth } from "./auth";

export function useEvent(id: string) {
  const { status, user } = useAuth();
  return useQuery({
    queryKey: ["event", id, user?.id ?? null],
    enabled: status !== "loading",
    queryFn: () => api<EventDetail>(`/events/${id}`),
  });
}

export function useMyRegistration(eventId: string) {
  const { status, isStudent } = useAuth();
  return useQuery({
    queryKey: ["my-registration", eventId],
    enabled: status === "authenticated" && isStudent,
    queryFn: async () =>
      (await api<{ registration: MyRegistrationView | null }>(`/events/${eventId}/my-registration`)).registration,
  });
}
