import { Suspense } from "react";
import { RequireRole } from "@/components/require-role";
import { Spinner } from "@/components/ui";
import { ManageEvent } from "./manage-event";

export default function ManageEventPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <RequireRole role="COLLEGE_ADMIN">
        <ManageEvent />
      </RequireRole>
    </Suspense>
  );
}
