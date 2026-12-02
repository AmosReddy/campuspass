import { Suspense } from "react";
import { Spinner } from "@/components/ui";
import { EventDetailView } from "./event-detail";

export default function EventPage() {
  return (
    <Suspense fallback={<Spinner label="Loading event" />}>
      <EventDetailView />
    </Suspense>
  );
}
