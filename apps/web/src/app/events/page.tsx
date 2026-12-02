import { Suspense } from "react";
import { Spinner } from "@/components/ui";
import { EventsBrowser } from "./events-browser";

export const metadata = { title: "All open events" };

export default function AllEventsPage() {
  return (
    <div className="space-y-8">
      <div className="max-w-2xl space-y-3">
        <h1 className="text-4xl font-extrabold sm:text-5xl">All open events</h1>
        <p className="text-lg text-ink-soft">Every upcoming event on CampusPass that you can register for.</p>
      </div>
      <Suspense fallback={<Spinner label="Loading events" />}>
        <EventsBrowser />
      </Suspense>
    </div>
  );
}
