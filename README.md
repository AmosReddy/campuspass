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
| Deployment | [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) (free tier: Vercel, Render, Neon, Supabase, Gmail) |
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

Every demo account's password is **`Password123`** (log in at http://localhost:3000/auth).

| Account | Who |
|---|---|
| `asha@vit.ac.in` | Student at VIT (college email → also sees VIT-only events) |
| `rahul@nitt.edu` | Student at NIT Trichy |
| `karthik.raj@gmail.com` | Picked VIT, but personal email → sees only VIT's open events |
| `admin@vit.ac.in` | VIT institute admin |

**Student**
1. Log in as **asha@vit.ac.in** → home shows **Events at Vellore Institute of Technology**, including the
   VIT-only robotics workshop. Log in as **rahul@nitt.edu** → that workshop never appears (its URL says "not found").
2. Search **"nit"** → NIT Trichy (short names match the email domain). Search **"Harvard"** → *not available on CampusPass yet*.
3. Open **Riviera Dance Battle** (3 seats) → **Register**. A 10-minute countdown starts and "spots left" drops —
   the seat is held. The form has your name, college, phone and (fixed) email → **Register**.
4. *Registration completed — your QR code has been sent to asha@vit.ac.in.* Open **Mailpit**
   (http://localhost:8025): the QR email is there.

**Institute admin**
5. Sign up a new college at **/auth → Sign up → Institute admin** (a Gmail address is refused — try it), or log in as
   **admin@vit.ac.in**. Tap **+** → fill the event → **Post**. It appears on the admin home and for students at once.
6. Open an event → **Scan event attenders** → scan the student's QR (or paste the code) → **Student verified**,
   and Mailpit shows *Welcome to <event>!*. Scan again → **Already verified**. A ticket for a different event is refused.
   (Check-in opens 2 hours before an event starts — post one starting soon to try it; the E2E test does exactly this.)

## Tests

```bash
pnpm lint && pnpm typecheck
pnpm test        # unit + integration (needs `pnpm infra:up`) — 132 tests incl. 500-way concurrency
pnpm test:e2e    # Playwright: the whole v1 story in a real browser (run `pnpm build` first)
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
