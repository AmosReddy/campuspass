# CLAUDE.md — CampusPass

CampusPass is a cross-college event discovery and ticketing platform. Verified colleges publish events; students from any institution discover them, register (solo or as a team), pay if needed, get a signed QR ticket by email, and check in at the venue.

**Read `docs/PRD.md` before working on any feature.** It is the source of truth for product requirements, roles, flows and phases.

---

## 1. About me and how to work with me

- I am a student and a beginner-to-intermediate developer. This project is for **learning and for my portfolio**, so I must understand everything we build.
- For every significant design decision, **explain the why in simple words**, mention the main alternative, and the trade-off.
- When you introduce a new concept (e.g., idempotency, outbox pattern, row locking), give me a 2–4 line explanation the first time.
- Build the project **the way a professional team would**: designed to be extended, scaled and maintained, not just to work today.
- Prefer clarity over cleverness. Code should be readable by a junior developer.

---

## 2. Tech stack (locked)

Do not change the stack or add a major dependency without asking me first and recording an ADR (see §8).

| Layer | Choice |
|---|---|
| Language | TypeScript 6.x everywhere (strict mode, ESM) — not 7.x until NestJS supports it (ADR-0001) |
| Monorepo | pnpm workspaces + Turborepo |
| Frontend | Next.js (App Router), Tailwind CSS, shadcn/ui, TanStack Query, React Hook Form + Zod |
| Backend API | NestJS |
| Background worker | Separate NestJS app (same codebase) consuming BullMQ queues |
| Database | PostgreSQL + Prisma (PostGIS for geospatial in Phase 2) |
| Cache / locks / rate limits | Redis |
| Queues | BullMQ (Redis) |
| Search | Meilisearch |
| Real-time | Socket.IO (or SSE where one-way is enough) |
| Auth | JWT access token (short-lived) + rotating refresh token in httpOnly cookie, Google OAuth |
| Payments | Razorpay (test mode) |
| File storage | S3-compatible storage (SeaweedFS locally — MinIO images are no longer free, see ADR-0001; Cloudflare R2 in production) |
| Email | Resend (Mailpit locally for catching emails) |
| Validation | Zod schemas shared between frontend and backend |
| Testing | Vitest/Jest (unit + integration), Testcontainers or Docker Compose for real Postgres/Redis in tests, Playwright (E2E), k6 (load) |
| Observability | Pino structured logging, Sentry, health endpoints, Prometheus-style metrics (later Grafana) |
| DevOps | Docker, Docker Compose, GitHub Actions |
| Hosting (target) | Vercel (web), Railway/Render/Fly (API + worker), Neon (Postgres), Upstash (Redis) |

Use the latest stable versions; check current docs before relying on version-specific APIs.

---

## 3. Repository structure

```
campuspass/
├── apps/
│   ├── web/            # Next.js frontend (students, organizers, admins, scanner PWA)
│   ├── api/            # NestJS HTTP API + WebSocket gateway
│   └── worker/         # NestJS background job processor (BullMQ consumers)
├── packages/
│   ├── shared/         # Zod schemas, shared types, constants, enums
│   ├── db/             # Prisma schema, migrations, seed scripts, DB client
│   └── config/         # Shared ESLint, TSConfig, Prettier configs
├── infra/
│   ├── docker-compose.yml   # Postgres, Redis, SeaweedFS (S3), Mailpit (Meilisearch in Phase 1)
│   └── k6/                  # Load test scripts
├── docs/
│   ├── PRD.md
│   ├── ARCHITECTURE.md      # System diagram, module map, data flow
│   ├── PROGRESS.md          # Roadmap checklist + session log
│   ├── API.md               # Or generated OpenAPI docs
│   └── adr/                 # Architecture Decision Records (0001-xxx.md)
└── .github/workflows/       # CI pipelines
```

---

## 4. Architecture: modular monolith, ready to split

We build a **modular monolith**: one deployable API, but internally split into modules with strict boundaries, so any module could later be extracted into its own service without rewriting it.

### Modules (backend)
`auth`, `users`, `colleges`, `events`, `registrations` (capacity, holds, waitlist, teams), `payments`, `tickets`, `checkin`, `notifications`, `search`, `certificates`, `analytics`, `admin`, `audit`.

### Boundary rules
- Each module owns its own tables. **No module queries another module's tables directly**; it calls that module's public service interface.
- Cross-module side effects (e.g., "registration confirmed → send ticket email → update search counts") go through **domain events**, not direct calls.
- Inside a module, layers are: **Controller** (HTTP only, no business logic) → **Service** (business logic) → **Repository** (data access). Keep them separate.
- Shared contracts (DTOs, Zod schemas, event payload types) live in `packages/shared`.

### Processes
- **api**: stateless; can run N instances behind a load balancer. No in-memory session or state.
- **worker**: runs all async jobs (emails, QR/certificate generation, hold expiry, waitlist promotion, search indexing, refunds, reminders). Scales independently from the API.
- **web**: Next.js; public event pages server-rendered for SEO and fast first load.

---

## 5. System design principles (apply everywhere)

1. **The database is the source of truth.** Redis is for speed (holds, cache, rate limits, queues), never the only copy of important data. Enforce invariants with DB constraints (unique, check, foreign keys) as the last line of defense.
2. **Design for concurrency.** Assume every endpoint is hit by many users at the same time. Use transactions, row-level locks or atomic conditional updates where correctness matters.
3. **Idempotency for every money/registration mutation.** Clients send an `Idempotency-Key`; webhooks are de-duplicated by the provider's event ID.
4. **Async by default for slow or failure-prone work.** Anything not needed for the HTTP response goes to a queue with retries, exponential backoff and a dead-letter queue.
5. **Transactional outbox.** When a DB change must trigger a job/event, write an outbox row in the same transaction and let a relay publish it. Never "commit, then hope the enqueue succeeds."
6. **Stateless, horizontally scalable services.** Config via environment variables, validated at startup (fail fast on missing config). Follow 12-factor app principles.
7. **Cache deliberately.** Cache read-heavy data (event pages, lists) with explicit TTLs and invalidation on writes. Never cache per-user sensitive data in shared caches.
8. **Defense in depth on security.** Validate all input (Zod), RBAC guard on every route, rate limiting, signed QR tickets (HMAC/JWT), webhook signature verification, secure cookies, CORS, helmet headers, no secrets in code or logs.
9. **Money and time.** Store money as integers in **paise**. Store all timestamps in **UTC**; convert for display only.
10. **Auditability.** Payments, refunds, role changes, and admin actions write to an append-only audit log.
11. **APIs are contracts.** REST, versioned under `/api/v1`, consistent error format, cursor-based pagination for lists, OpenAPI docs generated from code.
12. **Observability from day one.** Every request has a request ID propagated to logs and jobs. Health (`/health/live`, `/health/ready`) endpoints. Log business events (registration confirmed, payment failed).
13. **Feature flags / config switches** for risky features so they can be turned off without redeploying.
14. **Small, reversible changes.** Database changes only through Prisma migrations; migrations must be safe to run on a live database (additive first, then backfill, then remove).

---

## 6. Critical invariants (never break these)

- **Confirmed registrations (+ active holds) for an event never exceed its capacity.**
- **A registration is confirmed for a paid event only after a verified payment webhook.**
- **A payment is never captured twice for the same registration.**
- **Every captured payment ends in either a confirmed ticket or a refund** (handles the "paid after hold expired" race).
- **A ticket can be checked in only once.**
- **Users only access data their role and scope allow.**

Each invariant must have automated tests, including **concurrency tests** (e.g., 500 parallel registration attempts for 50 spots → exactly 50 succeed). Before implementing capacity holds, propose the design (Redis atomic operations + DB conditional update / row lock, hold expiry, release on failure), explain the trade-offs, and record an ADR.

---

## 7. How we work (follow this every session)

1. **Start of session:** read `docs/PROGRESS.md` to see where we left off.
2. **Plan before code:** for any feature, first produce a short plan (data model changes, API endpoints, jobs/events, edge cases, tests) and wait for my approval.
3. **Build in vertical slices:** one feature end to end (DB → API → worker → UI → tests) rather than all backend then all frontend.
4. **Small steps:** keep changes focused; don't refactor unrelated code without asking.
5. **Test as you go:** write tests alongside the code, not at the end.
6. **Verify before saying done:** run lint, typecheck, and tests; report results honestly. If something fails, say so.
7. **Update docs:** update `PROGRESS.md` (what was done, what's next), `ARCHITECTURE.md` when structure changes, and add an ADR for significant decisions.
8. **Commits:** small commits using Conventional Commits (`feat(registrations): add capacity hold`), on a feature branch. Never commit secrets or `.env` files.
9. **Ask, don't assume,** when requirements are unclear or a decision is hard to reverse.

### Definition of Done (per feature)
- [ ] Meets the requirement in `PRD.md`, including edge cases
- [ ] Input validation, authorization and error handling in place
- [ ] Unit + integration tests pass; critical paths have concurrency/E2E tests
- [ ] Lint and typecheck pass; CI is green
- [ ] Logs/metrics added for important events
- [ ] Docs updated (PROGRESS, ADR if a decision was made, API docs)

---

## 8. Architecture Decision Records

For every significant decision (library choice, data model approach, concurrency strategy, caching strategy, auth design), create `docs/adr/NNNN-short-title.md` with: **Context, Decision, Alternatives considered, Consequences.** Keep them short. These are part of my learning and portfolio.

---

## 9. Testing strategy

| Level | Tool | What |
|---|---|---|
| Unit | Vitest/Jest | Services, pure business logic, utilities |
| Integration | Jest + real Postgres/Redis (Testcontainers or Compose) | Repositories, transactions, queues, webhooks |
| Concurrency | Custom parallel tests | Capacity holds, idempotency, check-in |
| E2E | Playwright | Signup → find event → register → pay (test mode) → ticket → check-in |
| Load | k6 (`infra/k6/`) | Popular event opening; record p95 latency, error rate, zero overselling |

Never mock the database for tests of transactional or concurrency logic.

---

## 10. CI/CD and environments

- **Environments:** `local` (Docker Compose), `staging`, `production`. Separate config and secrets per environment; `.env.example` documents every variable.
- **CI (GitHub Actions) on every PR:** install → lint → typecheck → unit tests → integration tests (service containers) → build.
- **CD:** deploy on merge to `main` after CI passes; run DB migrations as a separate, explicit step.
- Docker images for `api` and `worker`; multi-stage builds, non-root user.

---

## 11. Commands

(Keep this section updated as scripts are added.)

```bash
pnpm install                 # install dependencies (pnpm 12; minimum-release-age policy stays ON — pin older versions instead of excluding)
cp .env.example .env         # local config (works as-is)
pnpm infra:up                # start Postgres, Redis, SeaweedFS, Mailpit (docker compose)
pnpm db:migrate              # run Prisma migrations (dev DB) — review generated SQL, see packages/db/README.md
pnpm --filter @campuspass/db migrate:test   # migrations on the test DB
pnpm db:seed                 # seed demo colleges, events, users (password: Password123)
pnpm build                   # build all packages
pnpm dev                     # run web (:3000), api (:4000), worker
pnpm lint && pnpm typecheck  # static checks
pnpm test                    # unit + integration tests (real Postgres/Redis/Mailpit)
pnpm test:e2e                # Playwright (after pnpm build)
docker build -f apps/api/Dockerfile -t campuspass-api .   # the image Render deploys (api + worker)
```

Deployment: see docs/DEPLOYMENT.md (Vercel + Render + Neon + Supabase + Gmail, ADR-0006).

Local URLs: app http://localhost:3000 · API http://localhost:4000/api/v1 · Mailpit http://localhost:8025

### Gotchas learned so far
- `apps/web` runs **Next.js 16 with Cache Components**: anything reading the URL, params or live data must be
  inside `<Suspense>`; read `apps/web/node_modules/next/dist/docs/` before using unfamiliar APIs.
- Next keeps previous pages mounted but hidden — scope Playwright selectors to a visible region (`banner`, `complementary`).
- On Windows, stopping a background `concurrently` may leave child `node` processes holding ports 3000/4000.
