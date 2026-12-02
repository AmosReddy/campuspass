# ADR-0005: Transactional outbox for side effects, signed QR tickets

- **Status:** Accepted
- **Date:** 2026-11-30

## Context
After a registration is confirmed the student must get their ticket email. Email is slow and can fail,
and must never block or undo a registration (PRD §6 Availability). We also need tickets that can't be
forged at the gate.

## Decision
**Outbox**
- In the same transaction that confirms the registration, write an `outbox_events` row
  (`registration.confirmed`).
- The worker's relay polls the outbox with `FOR UPDATE SKIP LOCKED` (several workers can run safely),
  adds a BullMQ job whose **jobId is the outbox row id** (so re-relaying never duplicates an email),
  then marks the row processed.
- Email jobs retry 6 times with exponential backoff; jobs that still fail stay in BullMQ's failed list
  (our dead-letter queue). The ticket is also always available on **My tickets**.

**QR tickets**
- The QR code contains a compact JWT signed with HMAC-SHA256 (`jti`, event id, registration id) using a
  separate `TICKET_SIGNING_SECRET`.
- `jti` changes whenever a registration is re-confirmed, so an old QR from a cancelled registration fails.
- Check-in = `UPDATE tickets SET checked_in_at = now() WHERE id = $1 AND checked_in_at IS NULL` — exactly
  one of any number of simultaneous scans succeeds.

## Alternatives considered
- **Enqueue directly after commit** — a crash between commit and enqueue loses the email forever.
- **Random ticket codes looked up in the DB** — simple, but can't be verified offline; the signed token
  lets the Phase 3 offline scanner check authenticity without a network.

## Consequences
- At-least-once delivery with idempotent consumers; emails arrive within ~1–2 s normally.
- One extra table and a polling loop; acceptable at this scale (Phase 3 can switch to LISTEN/NOTIFY or CDC).
