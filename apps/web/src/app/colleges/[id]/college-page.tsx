"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useParams } from "next/navigation";
import type { CollegeSummary } from "@campuspass/shared";
import { CollegeEvents } from "@/components/college-events";
import { CollegeSearch } from "@/components/college-search";
import { Notice, Spinner } from "@/components/ui";
import { ApiError, api } from "@/lib/api";

export function CollegePage() {
  const { id } = useParams<{ id: string }>();
  const college = useQuery({ queryKey: ["college", id], queryFn: () => api<CollegeSummary>(`/colleges/${id}`) });

  if (college.isPending) return <Spinner />;
  if (college.isError) {
    const missing = college.error instanceof ApiError && (college.error.status === 404 || college.error.status === 400);
    return (
      <div className="max-w-3xl space-y-6">
        <Notice tone="error">{missing ? "This college is not available on CampusPass." : college.error.message}</Notice>
        <CollegeSearch />
      </div>
    );
  }
  const c = college.data;

  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <Link href="/" className="text-sm font-semibold text-ink-soft hover:text-ink">
          ← Home
        </Link>
        <h1 className="text-4xl font-extrabold sm:text-5xl">{c.name}</h1>
        {c.city && <p className="text-lg text-ink-soft">{c.city}</p>}
      </div>
      <CollegeEvents collegeId={c.id} collegeName={c.name} />
    </div>
  );
}
