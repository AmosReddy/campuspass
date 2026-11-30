# CampusPass — Prototype Plan

## Context
CampusPass (`PRD.md`) is a cross-college event discovery + ticketing platform. `docs/CLAUDE.md` locks the stack,
the modular-monolith architecture and the working style (explain the why, ADRs, tests, vertical slices).
The user is a student building it for learning + portfolio. The folder holds only the two docs — no code,
no git repo, pnpm not installed (Node 26, Docker 29, git present).

**User's prototype scope (their words, condensed):**
- Student registration and **college registration** (no verification for now).
- The **college admin** manages the college account and **posts all events**: details, description, **poster**, capacity, **free events only**.
- Students from **any college** can search, find and register for **open-to-all** events; **college-only** events are visible **only to that college's students**.
- Event registration page with basic details → on completion the student gets a **unique QR code at their registered email**.
- On event day the QR is **scanned from the institution account** and verified.

**Constraints:** best technology per Claude's judgement within the locked stack; **everything free** until the prototype is done.

**Outcome:** a locally runnable, tested app covering the flow above, built on the real architecture so the
PRD Phase 1 MVP (payments, verification, organizers, volunteers…) grows from it without a rewrite.

## User-facing flows

**College admin**
1. `/college/signup`: college name, address, city, official email domain (e.g. `vit.ac.in`), admin name/email/password → college status `ACTIVE` (the `PENDING/APPROVED` verification step is modelled but switched off by a config flag).
2. Dashboard: list own events with registered / checked-in counts.
3. Create/edit event: title, description, category, tags, venue, start/end time, registration closes at, capacity, visibility (`OPEN` / `COLLEGE_ONLY`), poster image → Save draft → Publish.
4. Event registrations list (name, college, email, status).
5. **Scanner** page `/college/scan`: camera scans QR → green "Verified – <name>" / red "Already checked in" / red "Invalid or not for your event".

**Student**
1. `/signup`: name, email, password, select college from a list of registered colleges (or "Other / not listed").
2. `/events`: search box + filters (category/tag, college, date) — open events, plus own-college-only events when logged in.
3. Event page shows **"X spots left"** → **Register** → server places a **10-minute hold** on one seat → registration form with a visible countdown: full name (prefilled), phone, department, year of study → Submit → confirmed.
4. Confirmation screen + email with QR ticket; `/my-tickets` shows all tickets with QR; student can cancel a registration (frees the seat, invalidates the QR).

## Capacity & registration edge cases (all implemented + tested)
Seat states: `HELD` (10 min) → `CONFIRMED` | `EXPIRED` | `RELEASED`; `CONFIRMED` → `CANCELLED` / checked-in. `events.reserved` = active holds + confirmed.
| # | Case | Behaviour |
|---|---|---|
| 1 | Event full (`reserved = capacity`) | Register button shows "Full"; API returns 409 `EVENT_FULL` — atomic `UPDATE … WHERE reserved < capacity` |
| 2 | Many users click at the same instant | Exactly `capacity` holds succeed (concurrency test 500 → 50) |
| 3 | User starts registration | Seat held 10 min, counted as taken; countdown shown on the form |
| 4 | User abandons / closes tab | Hold expires at 10 min → seat back to pool (BullMQ delayed job + 1-min sweeper as safety net) |
| 5 | User clicks "Cancel" on the form | Seat released immediately |
| 6 | User clicks Register again / opens 2nd tab while holding | Same hold returned, no 2nd seat, timer not reset |
| 7 | One seat per user per event | Partial unique index on `(event_id, user_id)` for active statuses; already confirmed → "You're already registered" |
| 8 | Submit after hold expired | If a seat is free → new hold auto-taken and confirmed; else "Your hold expired and the event is now full" |
| 9 | Expiry job and submit at the same moment | Both use `UPDATE … WHERE status='HELD'`; only one wins, seat counted exactly once |
| 10 | Double-click submit / network retry | `Idempotency-Key` → same result, one registration |
| 11 | Registration not open | Rejected if event is draft/cancelled, after `reg_closes_at`, or after start |
| 12 | College-only event, outsider | Rejected at hold **and** confirm (404) |
| 13 | Non-student account (college admin) tries to register | 403 |
| 14 | Admin lowers capacity below `reserved` | Rejected with message showing current count |
| 15 | Student cancels confirmed registration | Seat freed, ticket invalid at scanner |
| 16 | Email delivery fails | Registration still confirmed; retries w/ backoff; QR always in `/my-tickets` |
| 17 | Check-in: duplicate, other college's event, tampered QR, cancelled ticket, outside window (2 h before start → event end) | Clear red message; parallel double-scan → exactly one success |
| 18 | Abuse / bots | Rate limit on hold/confirm/login endpoints |
| 19 | DB last line of defence | `CHECK (reserved >= 0 AND reserved <= capacity)` |

Anyone (logged out) can browse open events; registering requires login.

## Recommendations added (Claude's calls — override any)
1. **College-only gate = email domain match.** A student counts as "of College X" only if their account email ends with X's official domain. Without this, anyone could pick any college at signup and see/register for college-only events. It's free, needs no OTP, and becomes real verification later by adding an email link. Students who signed up with a personal Gmail still see all open events.
2. **Visibility enforced on the server**, not just hidden in the UI — list, detail, and register endpoints all check it (an unauthorized college-only event returns 404, so its existence isn't leaked).
3. **No overselling:** Postgres atomic conditional update (ADR-0002) + **concurrency test: 500 parallel registrations for 50 seats → exactly 50 succeed**. One registration per student per event (unique constraint).
4. **QR contains a signed token** (JWT, HS256, ticket id + event id) — can't be forged or edited; the scanner checks signature, that the event belongs to the scanning college, and does an atomic "checked in once" update (two parallel scans → exactly one success).
5. **Email is async**: registration commits + writes an outbox row in the same transaction; the worker sends the email with retries. If email is down, registration still succeeds and the QR is on `/my-tickets`.
6. **Search = Postgres full-text search** (`tsvector` + GIN index) instead of Meilisearch for the prototype — free, no extra service, good enough for hundreds of events. ADR notes Meilisearch as the upgrade.
7. **Posters → MinIO** (free S3-compatible, Docker) via presigned upload; validated type (jpg/png/webp) and size (≤ 2 MB). Same code works with Cloudflare R2 later.
8. **Scoped roles from day one** (`role_assignments(user, role, college_id?)`) with roles `STUDENT`, `COLLEGE_ADMIN`, `PLATFORM_ADMIN` — so `ORGANIZER`/`VOLUNTEER` slot in later without migrations pain.
9. Registration closes automatically at `registration_closes_at` or event start; editing capacity below current registrations is rejected.
10. Rate-limit signup/login/register endpoints (Nest throttler + Redis) — cheap protection.

## Technology (all free, local via Docker)
| Concern | Choice |
|---|---|
| Monorepo | pnpm (via `corepack`) + Turborepo |
| Web | Next.js App Router, Tailwind, shadcn/ui, TanStack Query, React Hook Form + Zod |
| API / Worker | NestJS ×2 (`apps/api`, `apps/worker`) |
| DB | PostgreSQL 17 + Prisma (full-text search via raw SQL migration) |
| Cache/queue/rate-limit | Redis + BullMQ |
| Files | MinIO |
| Email | Nodemailer → **Mailpit** (view at localhost:8025); Resend free tier only when deploying |
| QR | `qrcode` (generate) + `@zxing/browser` (scan in browser camera) + `jose` (JWT) |
| Auth | argon2 passwords, 15-min JWT access + rotating refresh token (httpOnly cookie, hashed in DB) |
| Tests | Vitest (unit + integration on real Docker Postgres/Redis), Playwright E2E |
| CI | GitHub Actions (free tier) |
| Later free hosting | Vercel Hobby, Neon, Upstash, Render free, Cloudflare R2 free |

## Data model (prototype)
`colleges(id, name, address, city, email_domain UNIQUE, status)` ·
`users(id, name, email UNIQUE, password_hash, college_id?)` ·
`role_assignments(user_id, role, college_id?)` · `refresh_tokens` ·
`events(id, college_id, title, description, category, tags[], venue, starts_at, ends_at, reg_closes_at, capacity, reserved, price_paise=0, visibility, status DRAFT|PUBLISHED|CANCELLED, poster_key, search_vector)` + `CHECK(reserved <= capacity)` ·
`registrations(id, event_id, user_id, full_name, phone, department, year, status, UNIQUE(event_id,user_id))` ·
`tickets(id, registration_id UNIQUE, token_jti, checked_in_at, checked_in_by)` ·
`outbox(id, type, payload, processed_at)` · `idempotency_keys` · `audit_log`.
All timestamps UTC; money in paise (always 0 for now, column ready for Razorpay).

## API (`/api/v1`, all inputs validated with shared Zod schemas)
Auth: `POST auth/student-signup`, `auth/college-signup`, `auth/login`, `auth/refresh`, `auth/logout`, `GET me` ·
Colleges: `GET colleges` (for signup dropdown) ·
Events: `GET events?q=&category=&college=&from=&cursor=`, `GET events/:id`, `POST/PATCH college/events`, `POST college/events/:id/publish`, `POST college/events/:id/poster-upload-url` ·
Registrations: `POST events/:id/holds` (start 10-min hold), `DELETE holds/:id` (release), `POST holds/:id/confirm` (form details, Idempotency-Key), `POST registrations/:id/cancel`, `GET me/tickets`, `GET college/events/:id/registrations` ·
Check-in: `POST college/checkin { token }` · Health: `/health/live`, `/health/ready`.

## Repo structure (CLAUDE.md §3)
```
CLAUDE.md (moved from docs/)   .env.example  .gitignore  turbo.json  pnpm-workspace.yaml
apps/web  apps/api  apps/worker
packages/shared  packages/db  packages/config
infra/docker-compose.yml   # postgres, redis, minio, mailpit
docs/PRD.md (moved)  docs/ARCHITECTURE.md  docs/PROGRESS.md  docs/adr/
.github/workflows/ci.yml
```
Also update PRD/CLAUDE.md where the prototype diverges (college admin posts events; organizer/volunteer roles deferred) — noted in PROGRESS.md, not by rewriting the PRD.

## Build order (vertical slices; each: short plan → code + tests → lint/typecheck/test green → PROGRESS.md → commit on feature branch)
0. **Housekeeping** – move docs, `git init`, `corepack enable`, `.gitignore`.
1. **Foundation** – monorepo, configs, docker-compose, Prisma schema + migration, seed (3 colleges, admins, 5 students, ~10 events mixing open/college-only), health endpoints, web shell, CI. ADR-0001 (modular monolith & stack).
2. **Auth & roles** – student signup, college signup, login/refresh/logout, RolesGuard, web pages. Tests: auth, role scoping, domain-match rule.
3. **Events (college admin)** – create/edit/publish, poster upload to MinIO, dashboard. Tests: only own college's admin can edit.
4. **Discovery** – public list, FTS search + filters, event detail (SSR), visibility rules. ADR-0003 (Postgres FTS). Tests: college-only never visible/registerable to outsiders.
5. **Registration** – 10-min holds, expiry job + sweeper, form + countdown, confirm, cancel, idempotency, outbox. ADR-0002. Tests for every edge case 1–15 incl. **concurrency 500→50** and expiry-vs-confirm race.
6. **QR ticket & email** – signed token, worker relay → BullMQ → Mailpit email with QR image, `/my-tickets`. Tests: retry, signature.
7. **Scanner & check-in** – college scan page + API, registrations list. Tests: valid / other college / tampered / **parallel double-scan → one success**.
8. **E2E + polish** – Playwright: college signup → post event → student signup → search → register → email QR → scan. README with demo script.

## Verification
- `docker compose -f infra/docker-compose.yml up -d` → `pnpm db:migrate && pnpm db:seed` → `pnpm dev`.
- `pnpm lint && pnpm typecheck && pnpm test && pnpm test:e2e` all green; CI green on GitHub.
- Manual demo: college admin posts an event with poster → student from another college sees open events but not college-only ones → student from same college (matching email domain) sees both → registers → QR email in Mailpit (localhost:8025) → college admin scans QR from phone/screen → "Verified"; scan again → "Already checked in".
