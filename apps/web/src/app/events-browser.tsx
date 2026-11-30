"use client";

import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { EventCategory, type CollegeSummary, type EventSummary, type Page } from "@campuspass/shared";
import { EventCard } from "@/components/event-card";
import { Button, Input, Notice, Select, Spinner } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { categoryLabel } from "@/lib/format";

export function EventsBrowser() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { status, user } = useAuth();

  const q = params.get("q") ?? "";
  const category = params.get("category") ?? "";
  const collegeId = params.get("collegeId") ?? "";
  const [text, setText] = useState(q);

  // Filters live in the URL, so a search can be shared or bookmarked.
  function setParam(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    router.replace(`${pathname}${next.size ? `?${next}` : ""}`, { scroll: false });
  }

  // Search as you type, but wait 300 ms after the last key press.
  useEffect(() => {
    if (text === q) return;
    const t = setTimeout(() => setParam("q", text.trim()), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  const colleges = useQuery({
    queryKey: ["colleges"],
    queryFn: () => api<{ items: CollegeSummary[] }>("/colleges"),
    staleTime: 5 * 60_000,
  });

  const events = useInfiniteQuery({
    // who's logged in changes what they can see (college-only events)
    queryKey: ["events", { q, category, collegeId, viewer: user?.id ?? null }],
    enabled: status !== "loading",
    initialPageParam: "",
    queryFn: ({ pageParam }) => {
      const search = new URLSearchParams({ limit: "12" });
      if (q) search.set("q", q);
      if (category) search.set("category", category);
      if (collegeId) search.set("collegeId", collegeId);
      if (pageParam) search.set("cursor", pageParam);
      return api<Page<EventSummary>>(`/events?${search}`);
    },
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

  const items = events.data?.pages.flatMap((p) => p.items) ?? [];
  const filtered = !!(q || category || collegeId);

  return (
    <section aria-label="Events" className="space-y-6">
      <form
        role="search"
        className="grid gap-3 sm:grid-cols-[1fr_200px_240px]"
        onSubmit={(e) => {
          e.preventDefault();
          setParam("q", text.trim());
        }}
      >
        <label className="sr-only" htmlFor="q">
          Search events
        </label>
        <Input
          id="q"
          type="search"
          placeholder="Search by event, topic or college"
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="h-12 text-base"
        />
        <label className="sr-only" htmlFor="category">
          Category
        </label>
        <Select id="category" value={category} onChange={(e) => setParam("category", e.target.value)} className="h-12">
          <option value="">All categories</option>
          {Object.values(EventCategory).map((c) => (
            <option key={c} value={c}>
              {categoryLabel[c]}
            </option>
          ))}
        </Select>
        <label className="sr-only" htmlFor="college">
          College
        </label>
        <Select id="college" value={collegeId} onChange={(e) => setParam("collegeId", e.target.value)} className="h-12">
          <option value="">All colleges</option>
          {colleges.data?.items.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
      </form>

      {user && !user.isVerifiedMember && user.roles.some((r) => r.role === "STUDENT") && (
        <Notice>
          You&apos;re seeing events open to everyone. Sign up with your college email address to also see events only for your
          college&apos;s students.
        </Notice>
      )}

      {events.isPending ? (
        <Spinner label="Loading events" />
      ) : events.isError ? (
        <Notice tone="error">{events.error.message}</Notice>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line px-6 py-12 text-center">
          <p className="font-display text-2xl font-bold">{filtered ? "No events match your search" : "No upcoming events yet"}</p>
          <p className="mt-2 text-ink-soft">
            {filtered ? "Try a different word or clear the filters." : "Check back soon — colleges add new events every week."}
          </p>
          {filtered && (
            <Button
              variant="outline"
              className="mt-5"
              onClick={() => {
                setText("");
                router.replace(pathname);
              }}
            >
              Clear filters
            </Button>
          )}
        </div>
      ) : (
        <>
          <ul className="grid gap-5 lg:grid-cols-2">
            {items.map((e) => (
              <li key={e.id}>
                <EventCard event={e} />
              </li>
            ))}
          </ul>
          {events.hasNextPage && (
            <div className="text-center">
              <Button variant="outline" onClick={() => events.fetchNextPage()} loading={events.isFetchingNextPage}>
                Show more events
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
