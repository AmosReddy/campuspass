import { Suspense } from "react";
import { RequireRole } from "@/components/require-role";
import { Spinner } from "@/components/ui";
import { CollegeDashboard } from "./dashboard";

export const metadata = { title: "My college" };

export default function CollegePage() {
  return (
    <Suspense fallback={<Spinner />}>
      <RequireRole role="COLLEGE_ADMIN">
        <CollegeDashboard />
      </RequireRole>
    </Suspense>
  );
}
