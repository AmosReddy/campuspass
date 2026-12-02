# CampusPass

Discover, register for and attend events across colleges. Verified colleges publish events; students from
any college find them, hold a seat for 10 minutes while they register, get a signed QR ticket by email,
and are checked in at the gate with one scan.

**Engineering focus:** correctness under pressure — no event is ever oversold, even when hundreds of
students click Register in the same second ([ADR-0002](docs/adr/0002-capacity-holds.md)).

| | |
|---|---|
| Product requirements | [docs/PRD.md](docs/PRD.md) |
| Architecture | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| Decisions (ADRs) | [docs/adr/](docs/adr) |
| Roadmap & progress | [docs/plans/project-roadmap.md](docs/plans/project-roadmap.md), [docs/PROGRESS.md](docs/PROGRESS.md) |

## Stack
TypeScript · pnpm + Turborepo · Next.js 16 · NestJS 12 · PostgreSQL 17 + Prisma 7 · Redis + BullMQ ·
SeaweedFS (S3) · Mailpit · Vitest · Playwright · GitHub Actions. Everything runs locally for free.

## Run it locally

Prerequisites: **Node 22+**, **pnpm** (`npm i -g pnpm`), **Docker Desktop**.

```bash
pnpm install
cp .env.example .env                 # works as-is for local development
pnpm infra:up                        # Postgres, Redis, SeaweedFS, Mailpit
pnpm db:migrate                      # create tables
pnpm --filter @campuspass/db migrate:test   # tables in the test database
pnpm db:seed                         # demo colleges, students and events
pnpm build                           # build all packages once
pnpm dev                             # web :3000 · api :4000 · worker
```

| What | Where |
|---|---|
| App | http://localhost:3000 |
| API | http://localhost:4000/api/v1 (health: `/health/ready`) |
| Email inbox (Mailpit) | http://localhost:8025 |

## 5-minute demo

Every demo account's password is **`Password123`**.

| Account | Who |
|---|---|
| `asha@vit.ac.in` | Student at VIT (college email → sees VIT-only events) |
| `rahul@nitt.edu` | Student at NIT Trichy |
| `karthik.raj@gmail.com` | Says VIT, but personal email → sees only open events |
| `admin@vit.ac.in` | VIT college account |

1. Open the app logged out: you see only **open** events.
2. Log in as **asha@vit.ac.in**: "Intro to Robotics Workshop (VIT students only)" appears. Log in as
   **rahul@nitt.edu**: it doesn't (and its URL returns "not found").
3. As Asha, open **Riviera Dance Battle** (3 seats) → **Register**. A 10-minute countdown starts and
   "spots left" drops — the seat is held. Fill the form → **Confirm registration**.
4. **My tickets** shows the QR. Open **Mailpit** (http://localhost:8025) — the same ticket arrived by email.
5. Log in as **admin@vit.ac.in** → **My college** → the event → Registrations shows Asha.
6. **Scan tickets**: point the camera at the QR (or paste the code from the ticket) → *Admit*.
   Scan again → *Already checked in*. (Seeded events are days away, so the scanner says check-in isn't
   open yet — create an event starting within 2 hours to see *Admit*. The E2E test does exactly this.)
7. Try registering a college account, creating an event with a poster, and publishing it.

## Tests

```bash
pnpm lint && pnpm typecheck
pnpm test        # unit + integration (needs `pnpm infra:up`) — 84 tests incl. 500-way concurrency
pnpm test:e2e    # Playwright: full flow in a real browser (run `pnpm build` first)
```

## Project layout
```
apps/web        Next.js UI (students, college admins, scanner)
apps/api        NestJS HTTP API — modular monolith
apps/worker     NestJS background jobs (emails, hold expiry, outbox relay)
packages/shared Zod schemas, enums, types shared by all apps
packages/db     Prisma schema, migrations, seed, DB operations
packages/config Shared TS/ESLint config
infra/          docker-compose for local services
docs/           PRD, architecture, ADRs, plans, progress
```
