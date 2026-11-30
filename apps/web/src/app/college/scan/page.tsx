import { Suspense } from "react";
import { RequireRole } from "@/components/require-role";
import { Spinner } from "@/components/ui";
import { Scanner } from "./scanner";

export const metadata = { title: "Scan tickets" };

export default function ScanPage() {
  return (
    <div className="mx-auto max-w-xl space-y-6">
      <h1 className="text-4xl font-extrabold">Scan tickets</h1>
      <Suspense fallback={<Spinner />}>
        <RequireRole role="COLLEGE_ADMIN">
          <Scanner />
        </RequireRole>
      </Suspense>
    </div>
  );
}
