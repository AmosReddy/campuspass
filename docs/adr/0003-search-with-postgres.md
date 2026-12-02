# ADR-0003: Event search with Postgres full-text search (for now)

- **Status:** Accepted (revisit in Phase 1)
- **Date:** 2026-11-30

## Context
Students search by keyword, tag, category, college and date. The stack lists Meilisearch, but the
prototype must stay simple and free, and has at most hundreds of events.

## Decision
Use Postgres full-text search:
- a generated `search_vector` column (title and tags weighted highest, then venue, then description)
  with a GIN index — Postgres keeps it up to date automatically;
- the last typed word gets prefix matching (`hack` → `hackathon`) only if it has 3+ letters,
  so short words like "ai" don't match "air";
- college name matched with `ILIKE`;
- **visibility is part of the SQL `WHERE`** (published AND (open OR viewer's college)), so a college-only
  event can never leak through search;
- keyset (cursor) pagination on `(starts_at, id)`.

## Alternatives considered
- **Meilisearch now** — typo tolerance and great relevance, but another service to run and keep in sync
  (outbox → indexer job), and visibility rules must be duplicated as index filters.
- **`ILIKE '%q%'` only** — simplest, but no ranking/stemming and can't use a normal index.

## Consequences
- No extra infrastructure; search results are always consistent with the database.
- No typo tolerance. Phase 1 adds Meilisearch fed by outbox events, keeping this query as a fallback.
