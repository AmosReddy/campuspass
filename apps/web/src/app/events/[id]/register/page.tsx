import { Suspense } from "react";
import { RequireRole } from "@/components/require-role";
import { Spinner } from "@/components/ui";
import { RegisterForm } from "./register-form";

export default function RegisterPage() {
  return (
    <div className="mx-auto max-w-xl">
      <Suspense fallback={<Spinner />}>
        <RequireRole role="STUDENT">
          <RegisterForm />
        </RequireRole>
      </Suspense>
    </div>
  );
}
