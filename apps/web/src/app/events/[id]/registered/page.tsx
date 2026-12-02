import { Suspense } from "react";
import { RequireRole } from "@/components/require-role";
import { Spinner } from "@/components/ui";
import { Registered } from "./registered";

export const metadata = { title: "Registration completed" };

export default function RegisteredPage() {
  return (
    <div className="mx-auto max-w-xl">
      <Suspense fallback={<Spinner />}>
        <RequireRole role="STUDENT">
          <Registered />
        </RequireRole>
      </Suspense>
    </div>
  );
}
