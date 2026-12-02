import { Suspense } from "react";
import { Spinner } from "@/components/ui";
import { AuthForms } from "./auth-forms";

export const metadata = { title: "Log in or sign up" };

export default function AuthPage() {
  return (
    <div className="mx-auto max-w-md">
      {/* reads ?mode=, ?type= and ?next= from the URL → must render inside Suspense (Next 16) */}
      <Suspense fallback={<Spinner />}>
        <AuthForms />
      </Suspense>
    </div>
  );
}
