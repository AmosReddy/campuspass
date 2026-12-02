# CampusPass — Progress

> Read this first every session (CLAUDE.md §7). Roadmap: [`plans/project-roadmap.md`](./plans/project-roadmap.md).
> Current milestone plan: [`plans/2026-11-30-prototype-plan.md`](./plans/2026-11-30-prototype-plan.md).

## Status: v1 release in progress — plan: [plans/2026-12-02-v1-release-plan.md](./plans/2026-12-02-v1-release-plan.md)

### v1 release checklist
- [x] Phase 0 — prototype merged to `main` (PR #1, CI green)
- [~] Phase 1 — deploy: code merged (PR #2); **waiting for the user to create host accounts** (docs/DEPLOYMENT.md)
- [x] Phase 2 — one login / sign-up page (`/auth`; institute domain from admin email; public email providers blocked; unlisted college name for students)
- [x] Phase 3 — student home (my college's events + college search, "not available"), college pages, admin home with + button, Post = create+publish, idempotent posting
- [x] Phase 4 — registration form (name, college, phone, fixed account email) + "Registration completed" page with QR; email resend sweeper (tickets.emailed_at)
- [x] Phase 5 — "Scan event attenders" per event (other events' tickets refused), "Student verified", "Welcome to <event>!" email via outbox (exactly once)
- [~] Phase 6 — docs updated (README demo, ARCHITECTURE, plan); **live verification waits for the deployment (Phase 1 accounts)**

## Phase 0 (prototype) — done

### Roadmap checklist — Phase 0
- [x] 0. Housekeeping — CLAUDE.md at root, PRD in docs/, git, pnpm
- [x] 1. Foundation — monorepo, Docker infra, Prisma schema + migration, seed, health, CI workflow
- [x] 2. Auth & roles — student + college signup, login, rotating refresh, global guard, domain membership
- [x] 3. Events — create/edit/publish/cancel, poster upload (S3), admin dashboard
- [x] 4. Discovery — full-text search, filters, cursor pagination, college-only visibility
- [x] 5. Registration — 10-min holds, expiry job + sweeper, confirm, cancel, idempotency, outbox
- [x] 6. QR ticket & email — signed tokens, worker relay → BullMQ → email with inline QR, My tickets
- [x] 7. Scanner & check-in — camera scanner + paste fallback, atomic single check-in, registrations list
- [x] 8. E2E — Playwright test of the full story
- [ ] CI run on GitHub — workflow written (`.github/workflows/ci.yml`) but **not yet run**: the repo has no GitHub remote yet

### Verification (2026-11-30, local)
| Check | Result |
|---|---|
| `pnpm lint` / `pnpm typecheck` | ✅ all 7 packages |
| `pnpm test` | ✅ 84 tests — shared 14, db 6, worker 5, api 59 (real Postgres/Redis/Mailpit) |
| `pnpm test:e2e` | ✅ 1 Playwright test, passed 4 runs in a row |
| Concurrency: 500 holds → 50 seats | ✅ exactly 50; mutation check (guard removed) makes it fail |
| Prototype edge cases 1–19 | ✅ each covered by a test (see `apps/api/test/*.test.ts`) |

### Deviations from the plan (and why)
- **SeaweedFS instead of MinIO** — MinIO no longer publishes free Docker images (ADR-0001).
- **Posters upload through the API** instead of presigned URLs — the server checks the real image bytes
  and no storage CORS setup is needed; 2 MB limit keeps it cheap.
- **Pages render in the browser** (TanStack Query inside Suspense) instead of server-rendering event
  pages — what you can see depends on who is logged in and the token lives in browser memory.
  Server-rendering open events for SEO is a Phase 1 task.
- **TypeScript 6.0** (not 7) and **ESM everywhere** — NestJS 12 compatibility (ADR-0001).
- **College admin does everything** for the prototype (no Organizer/Volunteer roles yet), as requested.

### Known limitations (accepted for the prototype)
- No email verification: college-only access uses exact email-domain match (ADR-0004).
- Two browser tabs refreshing at the exact same moment can trip refresh-token reuse detection and log the user out.
- No CSV export, waitlist, payments, Google login (Phase 1/2).

## Next up
1. **You:** create the host accounts — follow `docs/DEPLOYMENT.md` (Neon, Supabase, Gmail app password, Render, Vercel).
2. Claude: set `API_HEALTH_URL`, seed nothing, run the Playwright story against the live URL, check real Gmail delivery.
3. Later (not in v1): student/institute verification, customizable registration forms, payments, organizer/volunteer roles.

## Session log
- **2026-12-02** — Phase 5. Check-in + welcome-email outbox row in one transaction; E2E asserts exactly one welcome email. 132 unit/integration tests + E2E.
- **2026-12-02** — Phase 4. Tests caught: "+91 12345…" passing as an international number → fixed. Added a migration guard test (fails if any migration drops the search index / CHECK constraint). 126 unit/integration tests.
- **2026-12-02** — Phase 3. Tests caught: LIKE wildcards in college search ("%%" matched everything) → escaped; a test-only timestamp bug in the idempotency test. Screenshot review led to: search also matches the email domain ("nit" → nitt.edu); multi-day events show the end date. Old all-events browser kept at /events. 104 unit/integration tests.
- **2026-12-02** — Phase 2: single /auth page, simplified sign-up, migration `v1_simple_signup` (Prisma tried to drop the search index — removed by hand, as documented). 65 API tests.
- **2026-12-02** — User defined the v1 scope; plan approved. Merged PR #1. Phase 1 code: API+worker Docker image (verified locally as non-root, migrations on start), Render blueprint, Vercel config, Next.js same-origin API proxy (local + prod), keep-awake workflow, CI Docker build job, ADR-0006.
- **2026-11-30** — Planned the prototype with the user, built Phase 0 end to end. Decisions recorded in
  ADR-0001…0005. Bugs found by tests and fixed: email whitespace validation order; stale "my registration"
  cache after taking a hold (E2E); header needed a Suspense boundary under Next 16 Cache Components.
