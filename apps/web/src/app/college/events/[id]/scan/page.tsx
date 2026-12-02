import { Suspense } from "react";
import { RequireRole } from "@/components/require-role";
import { Spinner } from "@/components/ui";
import { EventScanner } from "./event-scanner";

export const metadata = { title: "Scan event attenders" };

export default function EventScanPage() {
  return (
    <div className="mx-auto max-w-xl space-y-6">
      <Suspense fallback={<Spinner />}>
        <RequireRole role="COLLEGE_ADMIN">
          <EventScanner />
        </RequireRole>
      </Suspense>
    </div>
  );
}
