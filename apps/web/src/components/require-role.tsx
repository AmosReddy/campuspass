"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useAuth } from "@/lib/auth";
import { Notice, Spinner } from "./ui";

/**
 * Page guard for the UI. It's a convenience only — the API checks permissions on every request,
 * so hiding a page here is never what keeps data safe.
 */
export function RequireRole({ role, children }: { role: "STUDENT" | "COLLEGE_ADMIN"; children: ReactNode }) {
  const { status, isStudent, isCollegeAdmin } = useAuth();
  if (status === "loading") return <Spinner />;
  if (status === "anonymous") {
    return (
      <Notice>
        <Link href="/login" className="font-semibold underline">
          Log in
        </Link>{" "}
        to see this page.
      </Notice>
    );
  }
  const ok = role === "STUDENT" ? isStudent : isCollegeAdmin;
  if (!ok) {
    return (
      <Notice tone="error">
        {role === "STUDENT" ? "This page is for student accounts." : "This page is for college accounts."}
      </Notice>
    );
  }
  return <>{children}</>;
}
