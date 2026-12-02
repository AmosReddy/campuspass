/**
 * Data operations that BOTH the api and the worker run. Each one is a single atomic SQL statement,
 * so it is safe even when many API/worker instances run it at the same time.
 */
import type { PrismaClient } from "./generated/prisma/client.js";

/**
 * Expire HELD registrations whose 10-minute hold has run out, and give their seats back — in ONE
 * statement, so "registration expired" and "seat returned" can never get out of sync.
 *
 * `WHERE status = 'HELD'` makes it race-safe: if the student confirms at the same instant, only one
 * of the two updates can win (Postgres locks the row), so the seat is counted exactly once.
 *
 * @param registrationId expire only this one (delayed job) — omit to sweep everything that is due.
 * @returns number of holds expired
 */
export async function expireDueHolds(
  db: Pick<PrismaClient, "$queryRaw">,
  opts: { registrationId?: string; now?: Date; limit?: number } = {},
): Promise<number> {
  const now = opts.now ?? new Date();
  const limit = opts.limit ?? 500;
  const rows = await db.$queryRaw<{ expired: bigint }[]>`
    WITH due AS (
      SELECT id FROM registrations
      WHERE status = 'HELD'
        AND hold_expires_at <= ${now}
        AND (${opts.registrationId ?? null}::uuid IS NULL OR id = ${opts.registrationId ?? null}::uuid)
      ORDER BY hold_expires_at
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    ),
    expired AS (
      UPDATE registrations r
      SET status = 'EXPIRED', hold_expires_at = NULL, updated_at = now()
      FROM due
      WHERE r.id = due.id
      RETURNING r.event_id
    ),
    per_event AS (
      SELECT event_id, count(*)::int AS n FROM expired GROUP BY event_id
    ),
    released AS (
      UPDATE events e
      SET reserved = e.reserved - per_event.n, updated_at = now()
      FROM per_event
      WHERE e.id = per_event.event_id
      RETURNING e.id
    )
    SELECT count(*)::bigint AS expired FROM expired`;
  return Number(rows[0]?.expired ?? 0);
}

export interface ClaimedOutboxEvent {
  id: string;
  type: string;
  payload: unknown;
  attempts: number;
}

/**
 * Claim a batch of unprocessed outbox rows. FOR UPDATE SKIP LOCKED lets several worker instances
 * poll at once without two of them grabbing the same row. Call inside a transaction and mark the
 * rows processed in that same transaction once they've been handed to the queue.
 */
export async function claimOutboxBatch(
  tx: Pick<PrismaClient, "$queryRaw">,
  limit = 20,
): Promise<ClaimedOutboxEvent[]> {
  return tx.$queryRaw<ClaimedOutboxEvent[]>`
    SELECT id, type, payload, attempts FROM outbox_events
    WHERE processed_at IS NULL
    ORDER BY created_at
    LIMIT ${limit}
    FOR UPDATE SKIP LOCKED`;
}

export interface TicketNeedingEmail {
  registrationId: string;
  ticketId: string;
  jti: string;
}

/**
 * Confirmed tickets whose QR email never went out (e.g. the queue lost the job when Redis restarted).
 * Only tickets issued more than `olderThanMs` ago (give the normal path time to finish) and only for
 * events that haven't ended (an email after the event is useless).
 */
export async function findTicketsNeedingEmail(
  db: Pick<PrismaClient, "$queryRaw">,
  opts: { olderThanMs: number; limit?: number; now?: Date },
): Promise<TicketNeedingEmail[]> {
  const now = opts.now ?? new Date();
  const issuedBefore = new Date(now.getTime() - opts.olderThanMs);
  return db.$queryRaw<TicketNeedingEmail[]>`
    SELECT t.registration_id AS "registrationId", t.id AS "ticketId", t.jti::text AS jti
    FROM tickets t
    JOIN registrations r ON r.id = t.registration_id
    JOIN events e ON e.id = r.event_id
    WHERE t.emailed_at IS NULL
      AND r.status = 'CONFIRMED'
      AND t.issued_at < ${issuedBefore}
      AND e.ends_at > ${now}
    ORDER BY t.issued_at
    LIMIT ${opts.limit ?? 100}`;
}
