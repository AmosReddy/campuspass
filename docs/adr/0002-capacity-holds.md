# ADR-0002: Capacity holds — never oversell

- **Status:** Accepted
- **Date:** 2026-11-30

## Context
Popular events fill in minutes. When a student clicks **Register** we hold one seat for **10 minutes**
while they fill a form; if they don't finish, the seat must come back. The invariant (CLAUDE.md §6):
**confirmed registrations + active holds never exceed capacity**, even with thousands of simultaneous clicks.

## Decision
**Postgres is the single source of truth, using an atomic conditional update.**

```sql
UPDATE events SET reserved = reserved + 1
WHERE id = $1 AND status = 'PUBLISHED' AND reserved < capacity;   -- 0 rows updated → "event full"
```
Postgres locks the row for the update and re-checks `reserved < capacity` for each waiting request, so
exactly `capacity` requests can ever succeed.

Supporting rules:
- `events.reserved` = HELD + CONFIRMED registrations. It changes only inside the same transaction as
  the registration status change, so the two can't drift.
- **One registration row per (event, student)** — `UNIQUE(event_id, user_id)`. Re-registering after an
  expiry or cancellation reuses the row. Requests for the same student lock that row (`SELECT … FOR UPDATE`)
  so double-clicks/two tabs are serialized; a race on the very first insert hits the unique constraint
  and is retried once.
- **Hold expiry:** the API schedules a BullMQ delayed job at the 10-minute mark; a repeating **sweeper**
  (every minute) is the safety net. Both run the same single SQL statement
  (`expireDueHolds`) that flips `HELD → EXPIRED` and decrements `reserved` together, guarded by
  `WHERE status = 'HELD'` so a confirm racing with expiry is counted exactly once.
- **Late submit:** if the hold expired but a seat is still free, confirm takes a seat again; otherwise
  `HOLD_EXPIRED`.
- **Last line of defence:** `CHECK (reserved >= 0 AND reserved <= capacity)` in the database.
- `Idempotency-Key` on confirm so retries/double-submits return the same result.

## Alternatives considered
| Option | Why not (for now) |
|---|---|
| Redis Lua counter in front of Postgres | Faster under extreme spikes, but two stores must stay in sync (crash between them, Redis restart). Add only if k6 shows the single hot row is the bottleneck. |
| `SELECT … FOR UPDATE` on the event + `COUNT(*)` | Correct but slower: the count grows with registrations and every request waits for the lock longer. |
| SERIALIZABLE isolation + retries | Correct, but many retries under contention and harder to reason about. |

## Consequences
- Proven by tests on a real database: 500 parallel holds for 50 seats → exactly 50 succeed
  (`apps/api/test/registrations.test.ts`), and a mutation check (removing the `reserved < capacity` guard)
  makes those tests fail.
- One "hot row" per event limits throughput to roughly a few hundred registrations/second per event —
  plenty for the prototype; to be measured with k6 in Phase 3.
