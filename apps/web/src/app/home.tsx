"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { CollegeEvents } from "@/components/college-events";
import { CollegeSearch } from "@/components/college-search";
import { buttonClass, Notice, Spinner } from "@/components/ui";
import { useAuth } from "@/lib/auth";

/**
 * Student home: "Events at <my college>" + a search bar to find other colleges.
 * Institute admins have their own home (/college). Visitors see the search and how to join.
 */
export function Home() {
  const { status, user, isCollegeAdmin } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (isCollegeAdmin) router.replace("/college");
  }, [isCollegeAdmin, router]);

  if (status === "loading" || isCollegeAdmin) return <Spinner />;

  const college = user?.college ?? null;

  return (
    <div className="space-y-10">
      <section className="max-w-3xl space-y-5">
        <h1 className="text-4xl font-extrabold sm:text-5xl">
          {college ? `Events at ${college.name}` : "Find events at colleges"}
        </h1>
        <CollegeSearch />
      </section>

      {status === "anonymous" ? (
        <section className="max-w-3xl space-y-4">
          <p className="text-lg text-ink-soft">
            Sign up with your college email to see your college&apos;s events — including the ones only for its students.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link href="/auth?mode=signup" className={buttonClass({ variant: "accent" })}>
              Sign up
            </Link>
            <Link href="/events" className={buttonClass({ variant: "outline" })}>
              Browse all open events
            </Link>
          </div>
        </section>
      ) : college ? (
        <section aria-label={`Events at ${college.name}`} className="space-y-5">
          {!user?.isVerifiedMember && (
            <Notice>
              You&apos;re seeing {college.name}&apos;s events that are open to everyone. Sign up with your {college.name} email address to
              also see events only for its students.
            </Notice>
          )}
          <CollegeEvents collegeId={college.id} collegeName={college.name} />
        </section>
      ) : (
        <Notice>
          {user?.unlistedCollegeName ? (
            <>
              <strong>{user.unlistedCollegeName}</strong> isn&apos;t on CampusPass yet, so there are no events from your college.
            </>
          ) : (
            <>Your college isn&apos;t on CampusPass yet.</>
          )}{" "}
          Search for another college above, or{" "}
          <Link href="/events" className="font-semibold underline">
            browse all open events
          </Link>
          .
        </Notice>
      )}
    </div>
  );
}
