import { Suspense } from "react";
import { Spinner } from "@/components/ui";
import { EventsBrowser } from "./events-browser";

export default function HomePage() {
  return (
    <div className="space-y-8">
      <div className="max-w-2xl space-y-3">
        <h1 className="text-4xl font-extrabold sm:text-5xl">What&apos;s on at colleges near you</h1>
        <p className="text-lg text-ink-soft">
          Hackathons, workshops, fests and talks from every college on CampusPass. Register in a minute and get your entry QR by
          email.
        </p>
      </div>
      {/* The list depends on the URL's ?q= and on who is logged in, so it renders in the browser. */}
      <Suspense fallback={<Spinner label="Loading events" />}>
        <EventsBrowser />
      </Suspense>
    </div>
  );
}
