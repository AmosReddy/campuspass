# CampusPass — Full Project Roadmap (phase by phase)

> **What** we build: `docs/PRD.md`. **How** we build: `CLAUDE.md`.
> Detailed plan for the current milestone: `docs/plans/2026-11-30-prototype-plan.md`.
> Progress and session log: `docs/PROGRESS.md`.

Each phase ends with a working, tested, demo-able product. Phases build on the same codebase. We never throw code away; we extend it.

```
Phase 0  Prototype (walking skeleton)   ← we are here
Phase 1  MVP: real product, deployed
Phase 2  Growth features
Phase 3  Scale, personalization, polish
```

Every feature in every phase follows the same loop (CLAUDE.md §7):
short plan → approval → code + tests → lint/typecheck/test green → docs (PROGRESS, ADR if needed) → small commit on a feature branch.

---

## Phase 0 — Prototype (walking skeleton)

**Goal:** prove the architecture and the most important rule ("never oversell") with the core flow working end to end on your laptop. 100% free.

**Features**
- Student signup/login (email + password). The student picks their college.
- College signup (verification switched off by a config flag). The college admin owns the account.
- The college admin creates, edits and publishes events: details, description, poster, capacity, free only, visibility `OPEN` / `COLLEGE_ONLY`.
- Students from any college search and filter events. College-only events are visible only to students of that college, matched by email domain.
- Register: 10-minute seat hold → basic-details form with a countdown → confirmed.
- A unique signed QR ticket is emailed (Mailpit locally) and also shown on "My tickets". Students can cancel.
- The college account scans the QR on event day → verified once; duplicates and fakes are rejected.

**Engineering**
- Monorepo: pnpm + Turborepo; `apps/web` (Next.js), `apps/api` + `apps/worker` (NestJS), `packages/shared|db|config`.
- Postgres + Prisma, Redis + BullMQ, SeaweedFS (S3-compatible posters), Mailpit, all in Docker Compose.
- Atomic capacity update, hold expiry job + sweeper, idempotency keys, transactional outbox, signed QR (JWT).
- Postgres full-text search, scoped roles, rate limiting, structured logs, health endpoints, CI on GitHub Actions.
- ADR-0001 (architecture & stack), ADR-0002 (capacity holds), ADR-0003 (search).

**Build steps:** 0 housekeeping → 1 foundation → 2 auth & roles → 3 events → 4 discovery → 5 registration & holds → 6 QR & email → 7 scanner → 8 E2E & polish.

**Exit criteria**
- All 19 edge cases in the prototype plan pass automated tests, including 500 parallel registrations for 50 seats → exactly 50 succeed.
- Playwright E2E runs end to end: college signup → post event → student signup → search → register → email QR → scan.
- CI is green. The README has a 5-minute demo script.

---

## Phase 1 — MVP (real product, deployed)

**Goal:** everything the PRD lists as Phase 1, on the internet with free-tier hosting, ready to show recruiters and real users.

### 1A. Accounts & trust
| Feature | Notes |
|---|---|
| Google login | OAuth via Google; links to an existing account with the same email |
| Student college-email verification | OTP/magic link to the college email → `verified student of College X`; replaces domain-only check for college-only events |
| College verification by platform admin | Turn the `PENDING → ACTIVE/REJECTED` flag on; proof-document upload; admin review screen; audit log |
| Organizer role | College admin adds/removes organizers; organizers create/manage events (college admin no longer has to do everything) |
| Volunteer role | Organizer assigns volunteers per event; scanner limited to that event only |
| Platform admin panel | Pending colleges, users, events, basic platform health |

### 1B. Payments (Razorpay test mode)
| Feature | Notes |
|---|---|
| Paid events | Price in paise; checkout during the 10-min hold |
| Webhook verification | Signature check; de-duplicate by Razorpay event ID; confirm **only** after a verified webhook |
| Idempotency | No double charge per registration; `payments` table linked to the receiving college (ready for Razorpay Route) |
| Late payment after hold expired | Auto-confirm if a seat is free, otherwise auto-refund (invariant: every capture → ticket or refund) |
| Reconciliation job | Periodically compare Razorpay payments vs DB, fix stragglers |
| ADR | Payment flow and state machine |

### 1C. Organizer tools
- Registrations list with filters + **CSV export**.
- Event dashboard: registered / checked-in / seats left.
- Edit or cancel a published event, with registrants notified by email.

### 1D. Search & media upgrades
- Meilisearch (typo tolerance, faster facets), kept in sync by worker jobs from the outbox. ADR.
- Poster image resizing/thumbnails in the worker.

### 1E. Production readiness
| Area | Work |
|---|---|
| Hosting (free tiers) | Vercel (web), Render (API + worker), Neon (Postgres), Upstash (Redis), Cloudflare R2 (posters), Resend (email) |
| CD | Deploy on merge to `main`; migrations as a separate step; staging + production envs |
| Docker | Multi-stage, non-root images for api and worker |
| Security | Helmet, CORS, CSRF strategy for cookies, OWASP review, secrets per environment, dependency scanning |
| Observability | Sentry (free tier), request IDs in logs + jobs, business metrics (registrations, failures) |
| Privacy | Students' data visible only to organizers of events they registered for; audit log for admin actions |
| Docs | OpenAPI docs generated from code, ARCHITECTURE.md diagram |

**Exit criteria:** deployed URL; Playwright E2E including paid flow in Razorpay test mode; payment invariants covered by concurrency tests; CI/CD green.

---

## Phase 2 — Growth features

| Feature | Key engineering points |
|---|---|
| **Waitlist + auto-promotion** | When a seat frees up, the next student gets a time-limited window to confirm/pay, else it passes on. Ordered queue per event, promotion job, concurrency tests |
| **Team registration** | Leader creates team → invite code; min/max size; capacity per team or per participant (organizer setting) |
| **Custom registration questions** | Organizer-defined fields (text, choice, file); answers stored as validated JSON |
| **Cancellations & refunds** | Organizer policy (deadline, % refund); Razorpay refunds API; audit log |
| **Certificates** | PDF generated in the worker for checked-in attendees, emailed; public verification URL with a signed ID |
| **Organizer analytics** | Registrations over time, revenue, check-in rate, attendee colleges; pre-aggregated tables |
| **Announcements** | Email + in-app notifications to all registrants; notification centre |
| **Events near me** | PostGIS, college/venue coordinates, radius search, map view. ADR |
| **Real-time** | Live "spots left" on event pages + live check-in count (SSE / Socket.IO with Redis adapter for multiple API instances) |

**Exit criteria:** each feature tested (waitlist promotion races, refund idempotency); live counts work across 2+ API instances.

---

## Phase 3 — Scale, personalization, polish

| Feature | Key engineering points |
|---|---|
| **"For you" feed** | Start with tag/interest scoring + popularity + distance; later ML recommendations (collaborative filtering), A/B compare |
| **Offline scanner PWA** | Installable; pre-downloads attendee list + public key, verifies QR signatures offline, syncs check-ins later with conflict rules |
| **Ratings & feedback** | Only for checked-in attendees; shown on college/event pages |
| **Moderation** | Report fake events; moderation queue for platform admins; suspend events/colleges |
| **Load testing** | k6 script for a popular event opening: 5,000 concurrent users; record p95 (list < 300 ms, hold < 500 ms), zero overselling |
| **Performance tuning** | Caching event pages/lists (Redis, CDN), DB indexes from real query plans, Redis seat-counter front *only if* k6 shows the hot row limits throughput (ADR) |
| **Monitoring dashboards** | Prometheus metrics + Grafana: registrations/min, queue depth, error rates, p95 latency; alerts |

**Exit criteria:** k6 report in `infra/k6/` meeting PRD targets; dashboards live; scanner works with Wi-Fi off.

---

## Cross-cutting rules (all phases)

- **Invariants are never broken:** capacity, payment-only-after-webhook, no double capture, every capture → ticket/refund, single check-in, scoped access. Each has a concurrency test.
- **Modular monolith:** modules own their tables; side effects go through domain events / outbox.
- **Docs as portfolio:** ADR for every significant decision; PROGRESS.md updated every session.
- **Free first:** stay on free tiers until real users need more. Document any paid upgrade in an ADR before adopting it.

## Out of scope (per PRD §8)
Real-money payouts/KYC, native mobile apps, numbered seat maps, multi-language support.
