# CampusPass — "For now" Plan (v1 release): phase by phase

## Context
The Phase 0 prototype is built, tested (84 tests + E2E) and on GitHub (PR #1, CI green, not merged).
The user has now defined exactly what the product must do **for now** and wants it **fully working,
deployed, and merged into GitHub phase by phase**. Only their listed features + edge-case handling for
them; no new features. Most of it exists — this plan reshapes the UI flows, adds a few fields, a
per-event scanner, a welcome email, and deployment.

**Decisions made with the user (2026-12-02):**
- Keep the event **poster** → production storage on **Supabase Storage** (S3-compatible, free, no card).
- **Keep** existing extras (draft, edit/cancel event, cancel registration, keyword search/filters, My tickets).
- Event form gets **end time + venue** (needed for scan window, hiding finished events, where to go).
- Emails via **Gmail SMTP with an app password** (free, no domain). Resend stays the later upgrade.

**Not in scope (user said "later"):** student/institute verification, customizable registration forms,
payments, organizer/volunteer roles, Meilisearch.

## What changes vs. today
| User requirement | Today | Change |
|---|---|---|
| One login/sign-up page, choose **Student / Institute admin**, name + college name + email + password | 3 pages; college signup asks address/city/domain | One `/auth` page with Log in / Sign up tabs and a type switch. Institute: domain taken from admin email; address/city removed (DB columns made optional). |
| Student home = **my college's events** + search bar for **other colleges**, "not available" if unregistered | Home = all open events, event keyword search | Home shows my college's events; search bar searches **colleges** → college page with its events; unknown college → "Not available on CampusPass yet". Old all-events browser kept at `/events`. |
| Admin home = own events + **"+"** → post page | Table dashboard, "Create event" | Event cards (same ticket-stub style) + floating **+** → post form. **Post** publishes immediately; "Save as draft" kept as secondary. |
| Registration form: **name, college, phone, email** → "Registration completed, QR sent to your email" | name, phone, dept, year → My tickets | New fields; completion page; QR also shown there as fallback. |
| Admin event page → **"Scan event attenders"** → **"Student verified"**; student gets **"Welcome to the event"** email | One general scanner, no welcome mail | Per-event scanner (only that event's tickets) + welcome email via outbox. |
| Deployed; phase-by-phase merged | Local only | Free-tier deployment; every phase = branch → PR → CI green → merge → auto-deploy. |

Kept unchanged: ticket-stub event cards, event detail + register page layout, 10-min hold with
countdown, one registration per account, atomic seat counter, signed QR, outbox, all existing tests.

---

## Phase 0 — Merge the prototype (5 min)
- Merge PR #1 (`feat/prototype` → `main`, CI already green). `main` becomes the deploy branch.

## Phase 1 — Deploy what exists (free tier)  → `feat/deploy`
Deploy first so every later phase goes live automatically on merge.

| Piece | Free host | Notes |
|---|---|---|
| Web | **Vercel** Hobby | Root `apps/web`. Next.js **rewrites `/api/v1/*` → API**, so the browser talks to one origin and the httpOnly refresh cookie keeps working (cross-site cookies are blocked by browsers). |
| API + worker | **Render** free web service (Docker) | One container runs both processes (`start.sh`: `prisma migrate deploy` → api + worker). Render free has no free background workers; code stays two separate apps. |
| Postgres | **Neon** free | Pooled URL for the app, direct URL for migrations. |
| Redis | **Render Key Value** free | Queues + rate limits. |
| Posters | **Supabase Storage** (S3 API) | Only env vars change (`S3_*`). |
| Email | **Gmail SMTP** (smtp.gmail.com:465, app password) | Sender = the user's Gmail. |

Work:
- `apps/api/Dockerfile` (multi-stage, non-root) building api + worker + db; `infra/render/start.sh`; `render.yaml` blueprint.
- `apps/web/next.config.ts` rewrites (`API_ORIGIN` env); web uses relative `/api/v1` in production.
- Cookie `secure: true` in production (already), CORS no longer needed in prod (same origin) but kept.
- GitHub Actions: `keep-awake.yml` cron pinging `/health/live` every 14 min (Render free sleeps after 15 min; cold start ≈ 50 s would break the first request).
- ADR-0006 "Free-tier deployment" (hosts, Gmail SMTP instead of Resend, Supabase instead of R2, sleeping/cold-start trade-offs).
- **User does once (I'll give exact click-by-click steps):** create Neon, Render, Vercel, Supabase accounts; Gmail 2-step verification + app password; paste secrets into the dashboards (secrets never go in git or this chat).
- Verify: live health check, seed demo data on Neon, run the Playwright E2E against the live URL.

## Phase 2 — One login / sign-up page  → `feat/auth-page`
- `/auth` page: tabs **Log in | Sign up**; Sign up has a **Student / Institute admin** switch.
  - Student: full name, college (searchable list of registered colleges + "My college isn't listed" → free text), college email, password.
  - Institute admin: admin name, college name, official email, password. College email domain = part after `@` of the admin email.
- Old `/login`, `/signup`, `/college/signup` redirect to `/auth`.
- API: `collegeSignupSchema` drops address/city/emailDomain inputs (migration makes `address`, `city` nullable — additive, safe). Student signup accepts `collegeName` text when college not listed (new nullable `users.college_name_text`).
- After login/sign-up: student → `/`, admin → `/college`.

Edge cases: duplicate email (409, shown on the email field) · admin email on a **public domain** (gmail.com, yahoo, outlook, hotmail, icloud, rediffmail, proton…) rejected — otherwise every Gmail user would be a "member" · a college with that domain already registered → "This college is already registered" · student email domain belongs to a different registered college than the one chosen → that college wins (membership = email domain) and the student is told · student with personal email → can sign up, sees only open events, with a hint to use college email · emails case-insensitive, trimmed · password rules shown inline · wrong email/password → one generic message · login rate limit (10/min) · already-logged-in visitor to `/auth` → redirected home.

## Phase 3 — Home pages, college search, post event  → `feat/home-and-posting`
Student home `/`:
- "Events at <my college>" list (open + college-only if member). Search bar = **college search** with suggestions → `/colleges/[id]` (that college's events; college-only hidden for outsiders). No match → **"<name> is not available on CampusPass yet."**
- New API: `GET /colleges?q=` (name contains, case-insensitive), `GET /colleges/:id`; events list already supports `collegeId`.
Admin home `/college`: own events as cards (all statuses, with status badge) + floating **+** button → `/college/events/new`.
Post form: poster (optional), title, description, date, start time, end time, venue, open-for-all / college-only, capacity → **Post** (create + publish in one call) or "Save as draft". Registration closes at start time (field removed from the form; existing column defaulted).
New event appears immediately on admin home and on matching students' homes/college pages.

Edge cases: student not linked to any registered college → home explains and shows the search · searching your own college works · finished events hidden from student lists · full events shown with "Full" · college-only never in other colleges' students' lists, college pages or direct URLs (404) · start in the past / end ≤ start rejected · capacity ≥ 1 whole number · poster JPG/PNG/WebP ≤ 2 MB (real bytes checked) · **double-click on Post** → `Idempotency-Key` on create, so only one event · search input trimmed, ≥ 2 characters, special characters harmless.

## Phase 4 — Registration form & completion page  → `feat/registration-form`
- Event page + Register button unchanged → 10-min hold → form: **name, college, phone, email**.
  Name prefilled from account; college prefilled (editable only if "not listed"); **email = account email, read-only** (the QR goes there); phone validated.
- Submit **Register** → `/events/[id]/registered`: "Registration completed. Your QR code has been sent to <email>." + QR shown as fallback + link to My tickets.
- Migration (additive): `registrations.college_name`; department/year become unused (kept nullable).
- Email reliability: `tickets.emailed_at` set by the worker after sending; the existing sweeper also re-queues confirmed tickets with no `emailed_at` after 5 min (same job id → no duplicates). Covers Redis restarts on the free tier (no persistence).

Edge cases (all from the prototype plan, kept + retested): 10-min hold with countdown, seat returns on expiry or "Cancel", same hold on second click/tab, one registration per account, full event, submit after hold expired (seat if free, else clear message), double-submit idempotency, registration closes at start, college-only outsiders 404, admin accounts can't register, cancelled/draft events closed, plus: phone 10-digit Indian or +country format · refreshing the completion page doesn't re-register · email failure never undoes the registration.

## Phase 5 — Scan event attenders + welcome email  → `feat/event-scanner`
- Admin event page (`/college/events/[id]`) gets **"Scan event attenders"** → `/college/events/[id]/scan` (camera + paste fallback, existing scanner component).
- API `POST /college/events/:id/checkin {token}` → success shows **"Student verified"** + name.
- Same transaction as the check-in update writes outbox `checkin.completed`; worker sends **"Welcome to <event>"** email.

Edge cases: ticket for **another event of the same college** → "This ticket is for <other event>" · other college's ticket · forged/edited QR · old QR after re-registering · cancelled registration · second scan → "Already verified at hh:mm" and **no second welcome email** · two phones scanning at once → exactly one succeeds · scan window = 2 h before start until end time, with a clear message · camera permission denied → paste box · only the host college admin can open the scanner.

## Phase 6 — Final verification & docs  → `docs/v1-release`
- Full Playwright story on the live site: institute signs up via `/auth` → posts event with poster → student signs up → finds it via college search → registers → completion page → QR email (Gmail) → admin scans → "Student verified" → welcome email.
- Update README demo, ARCHITECTURE, PROGRESS, CLAUDE.md commands; copy this plan to `docs/plans/`.

---

## How every phase is delivered
1. Short per-phase recap of exact endpoints/migrations at start (from this plan) → build on a feature branch.
2. Tests alongside code: API integration tests for each new rule/edge case, update Playwright E2E.
3. `pnpm lint && pnpm typecheck && pnpm test && pnpm test:e2e` green locally.
4. Commit (Conventional Commits) → push → PR → **CI green** → merge to `main` → Vercel + Render auto-deploy → check the live site.
5. Update `docs/PROGRESS.md`; ADR when a decision is made.

## Critical files (representative)
- Auth: `packages/shared/src/schemas/auth.ts`, `apps/api/src/modules/auth/auth.service.ts`, `apps/web/src/app/auth/page.tsx` (new)
- Colleges/home: `apps/api/src/modules/colleges/*`, `apps/web/src/app/page.tsx`, `apps/web/src/app/colleges/[id]/` (new), `apps/web/src/app/college/dashboard.tsx`
- Posting: `packages/shared/src/schemas/events.ts`, `apps/api/src/modules/events/events.service.ts`, `apps/web/src/app/college/event-form.tsx`
- Registration: `packages/shared/src/schemas/registrations.ts`, `apps/api/src/modules/registrations/registrations.service.ts`, `apps/web/src/app/events/[id]/register/register-form.tsx`, worker `ticket-email.service.ts`, `packages/db/src/operations.ts`
- Scanner: `apps/api/src/modules/checkin/*`, `apps/web/src/app/college/scan/scanner.tsx` (reused), worker welcome email
- Deploy: `apps/api/Dockerfile`, `render.yaml`, `apps/web/next.config.ts`, `.github/workflows/keep-awake.yml`, `docs/adr/0006-free-tier-deployment.md`
- Migrations: new additive Prisma migrations in `packages/db/prisma/migrations/`

## Verification
- Local: `pnpm infra:up && pnpm build && pnpm lint && pnpm typecheck && pnpm test && pnpm test:e2e`.
- CI: every PR green before merge.
- Live: `/api/v1/health/ready` ok on Render; Playwright E2E run with `baseURL` = Vercel URL; real Gmail inbox receives QR + welcome emails; concurrency test (500 → 50) still passes in CI.
