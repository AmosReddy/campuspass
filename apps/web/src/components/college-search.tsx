"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { CollegeSummary } from "@campuspass/shared";
import { api } from "@/lib/api";
import { Button, Input } from "./ui";

/** Waits until the user stops typing for `ms` before returning the new value. */
function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return debounced;
}

/**
 * Search registered colleges by name. Matches show as links; no match shows "not available".
 * Pressing Enter with exactly one match opens that college's page.
 */
export function CollegeSearch() {
  const router = useRouter();
  const [text, setText] = useState("");
  const q = useDebounced(text.trim(), 250);
  const enough = q.length >= 2;

  const results = useQuery({
    queryKey: ["college-search", q.toLowerCase()],
    enabled: enough,
    queryFn: () => api<{ items: CollegeSummary[] }>(`/colleges?q=${encodeURIComponent(q)}`),
    staleTime: 60_000,
  });
  const items = results.data?.items ?? [];

  return (
    <div className="space-y-3">
      <form
        role="search"
        className="flex gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (items.length === 1) router.push(`/colleges/${items[0]!.id}`);
        }}
      >
        <label htmlFor="college-search" className="sr-only">
          Search for a college
        </label>
        <Input
          id="college-search"
          type="search"
          autoComplete="off"
          placeholder="Search another college by name"
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="h-12 text-base"
        />
        <Button type="submit" variant="primary" className="h-12" disabled={items.length !== 1}>
          Search
        </Button>
      </form>

      <div aria-live="polite">
        {text.trim().length === 1 ? (
          <p className="text-sm text-ink-soft">Keep typing — at least 2 letters.</p>
        ) : !enough ? null : results.isPending || q !== text.trim() ? (
          <p className="text-sm text-ink-soft">Searching…</p>
        ) : results.isError ? (
          <p className="text-sm text-rust">{results.error.message}</p>
        ) : items.length === 0 ? (
          <p className="rounded-lg border border-dashed border-line bg-card px-4 py-3 text-[15px]">
            <strong>&ldquo;{q}&rdquo;</strong> is not available on CampusPass yet.
          </p>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-card" aria-label="Matching colleges">
            {items.map((c) => (
              <li key={c.id}>
                <Link href={`/colleges/${c.id}`} className="flex items-baseline justify-between gap-3 px-4 py-3 hover:bg-paper">
                  <span className="font-semibold">{c.name}</span>
                  {c.city && <span className="text-sm text-ink-soft">{c.city}</span>}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
