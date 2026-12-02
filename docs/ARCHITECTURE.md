# CampusPass — Architecture

> Product requirements: [`PRD.md`](./PRD.md). Decisions and their reasons: [`adr/`](./adr).

## Deployment (ADR-0006)

```
Browser ──HTTPS──▶ Vercel (Next.js)          /api/v1/* is forwarded (same origin → httpOnly cookie works)
                       │
                       ▼
             Render free web service — ONE container (infra/render/start.sh):
               prisma migrate deploy → API (NestJS) + worker (NestJS) side by side
                 │            │             │
                 ▼            ▼             ▼
           Neon Postgres   Render Key Value (Redis)   Supabase Storage (posters) · Gmail SMTP (emails)
```
Locally the same shape runs with Docker Compose (Postgres, Redis, SeaweedFS, Mailpit).

## System overview

```
            Browser (Next.js app, :3000)
   students · college admins · gate scanner (camera)
                    │  HTTPS, JSON, Bearer access token
                    │  + httpOnly refresh cookie
                    ▼
        ┌──────────────────────────┐        ┌─────────────────────────────┐
        │  API  (NestJS, :4000)     │        │  Worker (NestJS, no HTTP)   │
        │  stateless, N instances   │        │  N instances                │
        │                           │        │  • outbox relay (poll)      │
        │  auth · users · colleges  │        │  • email queue → SMTP       │
        │  events · registrations   │        │  • holds queue → expiry     │
        │  tickets · checkin        │        │  • sweeper every 60 s       │
        │  audit · outbox · health  │        └──────┬───────────┬──────────┘
        └──┬──────────┬───────┬─────┘               │           │
           │          │       │ delayed jobs        │           │
           ▼          ▼       ▼                     ▼           ▼
     PostgreSQL     Redis (BullMQ queues,      PostgreSQL   Mailpit (local) /
   (source of truth) rate-limit counters)                   Resend (prod)
           ▲
           │ posters
     S3-compatible storage (SeaweedFS local / Cloudflare R2 prod)
```

## Repository map

| Path | What lives there |
|---|---|
| `apps/web` | Next.js 16 App Router UI. Pages fetch data in the browser with TanStack Query (visibility depends on the logged-in user). |
| `apps/api` | HTTP API under `/api/v1`. `src/modules/*` = one folder per module; `src/common` = guard, errors, validation; `src/infra` = Prisma, Redis, queues, storage. |
| `apps/worker` | Background jobs: outbox relay, ticket emails, hold expiry + sweeper. |
| `packages/shared` | Zod schemas (used by both web forms and API validation), enums, constants, response types. `shared/server` = ticket token signing (server only). |
| `packages/db` | Prisma schema, migrations (with hand-written SQL), seed, `createPrismaClient()`, shared atomic SQL operations. |
| `packages/config` | Shared TypeScript and ESLint config. |
| `infra/docker-compose.yml` | Postgres, Redis, SeaweedFS (S3), Mailpit. |

## Module ownership (API)

| Module | Owns tables | Public methods other modules use |
|---|---|---|
| auth | `refresh_tokens` | — (global `AccessTokenService` for the guard) |
| users | `users`, `role_assignments` | `toAuthUser`, `findSummaries` |
| colleges | `colleges` | `findByEmail`, `findById` |
| events | `events` (incl. the `reserved` seat counter) | `getVisibleForRegistration`, `tryReserveSeat(tx)`, `releaseSeat(tx)`, `findById`, `findManyByIds`, `getOwnEvent` |
| registrations | `registrations`, `idempotency_keys` | `findById` |
| tickets | `tickets` | `issue(tx)`, `renderQr`, `findByJti`, `markCheckedIn` |
| checkin | — | — |
| outbox / audit | `outbox_events` / `audit_logs` | `add(tx, …)` / `record(tx, …)` |

Rule: a module never writes another module's tables. When an action spans modules (confirming a
registration), the caller opens one transaction and passes `tx` to each owner's method (ADR-0001).

## Key flows

### Register for an event (hold → confirm)
```
Student clicks Register
  → POST /events/:id/holds
      tx: visible? open? lock my registration row
          already CONFIRMED → 409 ALREADY_REGISTERED
          active HELD       → return same hold (no new seat)
          else UPDATE events SET reserved+1 WHERE reserved < capacity   (0 rows → 409 EVENT_FULL)
               registration → HELD, hold_expires_at = now + 10 min
      after commit: BullMQ delayed job "expire-hold" at +10 min
Student submits form (Idempotency-Key)
  → POST /holds/:id/confirm
      tx: lock registration; HELD → CONFIRMED (or re-take a seat if it expired)
          issue ticket (new jti) · write outbox "registration.confirmed" · audit
Worker relay → email job → QR email to the account's address
If never submitted → expiry job / sweeper: HELD → EXPIRED and reserved−1 in ONE statement
```

### Check-in ("Scan event attenders") and the welcome email
```
Admin opens an event → Scan event attenders → POST /college/events/:eventId/checkin { token }
  event belongs to the admin's college (else 404) → verify HMAC signature → ticket by jti →
  ticket's event = THIS event (else TICKET_WRONG_EVENT) → registration still CONFIRMED →
  inside window (start−2h … end) →
  tx: UPDATE tickets SET checked_in_at WHERE checked_in_at IS NULL   (0 rows → "Already verified")
      + outbox "checkin.completed"
→ "Student verified".  Worker relay → email queue → "Welcome to <event>!" (once: a repeat scan writes no outbox row)
```

### Email safety net
```
Worker sends the QR email → sets tickets.emailed_at (only if the ticket wasn't re-issued meanwhile)
Every 5 min: confirmed tickets with emailed_at NULL, issued > 5 min ago, event not ended
  → re-queue the email (job id = ticket id + jti, so never twice)
```
Why: the free Redis keeps queues in memory only; a restart could drop a queued email.

## Cross-cutting
- **Validation:** shared Zod schemas; one error format `{ error: { code, message, details, requestId } }`.
- **Security:** global auth guard (private by default), roles + scope checks, helmet, CORS to the web
  origin only, Redis-backed rate limits, httpOnly refresh cookie, argon2id, magic-byte check on uploads,
  secrets only from env (validated at startup).
- **Observability:** Pino JSON logs with a request id on every line and in every error response;
  `/health/live` and `/health/ready` (DB + Redis).
- **Time & money:** timestamps stored in UTC (shown in IST); money columns in paise (all 0 for now).
