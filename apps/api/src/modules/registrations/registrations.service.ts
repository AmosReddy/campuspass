import { createHash } from "node:crypto";
import { HttpStatus, Injectable, Logger } from "@nestjs/common";
import { Prisma, PRISMA_UNIQUE_VIOLATION } from "@campuspass/db";
import {
  ErrorCode,
  HOLD_DURATION_MS,
  isRegistrationOpen,
  OutboxEventType,
  type confirmRegistrationSchema,
  type HoldView,
  type MyRegistrationView,
  type RegistrantView,
  type RegistrationStats,
  type RegistrationStatus,
  type TicketView,
} from "@campuspass/shared";
import type { z } from "zod";
import { PrismaService, type Tx } from "../../infra/prisma.service.js";
import { QueueService } from "../../infra/queues.js";
import { hasRole, type AuthUser } from "../../common/auth/auth-user.js";
import { AppError } from "../../common/errors/app-error.js";
import { AuditService } from "../audit/audit.service.js";
import { EventsService } from "../events/events.service.js";
import { OutboxService } from "../outbox/outbox.service.js";
import { TicketsService } from "../tickets/tickets.service.js";
import { UsersService } from "../users/users.service.js";

type ConfirmDetails = z.output<typeof confirmRegistrationSchema>;

/** A registration row read with `SELECT … FOR UPDATE` (locked until our transaction ends). */
interface LockedRegistration {
  id: string;
  event_id: string;
  user_id: string;
  status: RegistrationStatus;
  hold_expires_at: Date | null;
}

/**
 * Owns the `registrations` table: seat holds, confirmation, cancellation.
 *
 * How we stay correct when many students click at once:
 *  • Seats are taken by EventsService.tryReserveSeat — an atomic conditional UPDATE (can't oversell).
 *  • There is exactly one registration row per (event, student) — a UNIQUE constraint (one seat each).
 *  • Before changing a registration we lock its row (SELECT … FOR UPDATE), so two requests from the
 *    same student (double-click, two tabs) are handled one after the other, never interleaved.
 *  • The seat change and the registration change happen in the SAME transaction: both or neither.
 */
@Injectable()
export class RegistrationsService {
  private readonly logger = new Logger(RegistrationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsService,
    private readonly tickets: TicketsService,
    private readonly users: UsersService,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
    private readonly queues: QueueService,
  ) {}

  // ───────────────────────────── 1. start a 10-minute hold ─────────────────────────────

  async startHold(user: AuthUser, eventId: string, now = new Date()): Promise<HoldView> {
    this.requireStudent(user);
    const result = await this.retryOnUniqueRace(() =>
      this.prisma.transaction(async (tx) => {
        const event = await this.events.getVisibleForRegistration(tx, eventId, user);
        const existing = await this.lockByEventAndUser(tx, eventId, user.id);

        if (existing?.status === "CONFIRMED") {
          throw AppError.conflict(ErrorCode.ALREADY_REGISTERED, "You're already registered for this event", {
            registrationId: existing.id,
          });
        }
        if (!isRegistrationOpen(event, now)) {
          throw AppError.conflict(ErrorCode.REGISTRATION_CLOSED, "Registration for this event is closed");
        }

        if (existing?.status === "HELD" && existing.hold_expires_at && existing.hold_expires_at > now) {
          // Second click / second tab: hand back the SAME hold. No new seat, timer NOT reset.
          return { id: existing.id, holdExpiresAt: existing.hold_expires_at, isNew: false };
        }

        const holdExpiresAt = new Date(now.getTime() + HOLD_DURATION_MS);
        if (existing?.status === "HELD") {
          // Its time ran out but the worker hasn't returned the seat yet → the seat is still ours: renew.
          await tx.registration.update({ where: { id: existing.id }, data: { holdExpiresAt } });
          return { id: existing.id, holdExpiresAt, isNew: true };
        }

        // No active seat (new, or previously EXPIRED / RELEASED / CANCELLED) → take one, if any left.
        if (!(await this.events.tryReserveSeat(tx, eventId))) {
          throw AppError.conflict(ErrorCode.EVENT_FULL, "Sorry — this event is full");
        }
        const reg = existing
          ? await tx.registration.update({
              where: { id: existing.id },
              data: { status: "HELD", holdExpiresAt, confirmedAt: null, cancelledAt: null },
            })
          : await tx.registration.create({ data: { eventId, userId: user.id, status: "HELD", holdExpiresAt } });
        return { id: reg.id, holdExpiresAt, isNew: true };
      }),
    );

    if (result.isNew) {
      await this.queues.scheduleHoldExpiry(result.id, result.holdExpiresAt);
      this.logger.log({ registrationId: result.id, eventId }, "Seat held");
    }
    return { registrationId: result.id, eventId, status: "HELD", holdExpiresAt: result.holdExpiresAt.toISOString() };
  }

  // ───────────────────────────── 2. give the seat back early ─────────────────────────────

  async releaseHold(user: AuthUser, registrationId: string): Promise<void> {
    await this.prisma.transaction(async (tx) => {
      const reg = await this.lockOwned(tx, registrationId, user.id);
      if (reg.status === "RELEASED" || reg.status === "EXPIRED") return; // already gone — nothing to do
      if (reg.status !== "HELD") {
        throw AppError.conflict(ErrorCode.CONFLICT, "This registration is not on hold — cancel it instead");
      }
      await tx.registration.update({ where: { id: reg.id }, data: { status: "RELEASED", holdExpiresAt: null } });
      await this.events.releaseSeat(tx, reg.event_id);
    });
  }

  // ───────────────────────────── 3. submit the form → confirmed ─────────────────────────────

  async confirm(
    user: AuthUser,
    registrationId: string,
    details: ConfirmDetails,
    idempotencyKey: string | undefined,
    now = new Date(),
  ): Promise<MyRegistrationView> {
    this.requireStudent(user);
    const scope = `confirm:${registrationId}`;
    const requestHash = createHash("sha256").update(JSON.stringify(details)).digest("hex");

    // Idempotency: a retried request with the same key gets the original answer, not a second action.
    if (idempotencyKey) {
      const previous = await this.prisma.db.idempotencyKey.findUnique({
        where: { userId_key: { userId: user.id, key: idempotencyKey } },
      });
      if (previous) {
        if (previous.scope !== scope || previous.requestHash !== requestHash) {
          throw new AppError(
            HttpStatus.UNPROCESSABLE_ENTITY,
            ErrorCode.IDEMPOTENCY_KEY_REUSED,
            "This Idempotency-Key was already used for a different request",
          );
        }
        return previous.responseBody as unknown as MyRegistrationView;
      }
    }

    const { view, confirmedNow } = await this.prisma.transaction(async (tx) => {
      const reg = await this.lockOwned(tx, registrationId, user.id);
      const event = await this.events.getVisibleForRegistration(tx, reg.event_id, user);
      const view: MyRegistrationView = { id: reg.id, eventId: reg.event_id, status: "CONFIRMED", holdExpiresAt: null };

      if (reg.status === "CONFIRMED") return { view, confirmedNow: false }; // double submit → same result

      if (!isRegistrationOpen(event, now)) {
        throw AppError.conflict(ErrorCode.REGISTRATION_CLOSED, "Registration for this event is closed");
      }
      if (reg.status !== "HELD") {
        // The hold expired (or was released) and its seat went back to the pool. Try to grab a seat again.
        if (!(await this.events.tryReserveSeat(tx, reg.event_id))) {
          throw AppError.conflict(ErrorCode.HOLD_EXPIRED, "Your 10-minute hold expired and the event is now full");
        }
      }

      await tx.registration.update({
        where: { id: reg.id },
        data: {
          status: "CONFIRMED",
          holdExpiresAt: null,
          confirmedAt: now,
          cancelledAt: null,
          fullName: details.fullName,
          phone: details.phone,
          department: details.department,
          yearOfStudy: details.yearOfStudy,
        },
      });
      const ticket = await this.tickets.issue(tx, reg.id);
      // Same transaction → the ticket email is guaranteed to be sent eventually (see OutboxService).
      await this.outbox.add(tx, OutboxEventType.REGISTRATION_CONFIRMED, { registrationId: reg.id, ticketId: ticket.id });
      await this.audit.record(tx, {
        actorId: user.id,
        action: "registration.confirm",
        entityType: "registration",
        entityId: reg.id,
        data: { eventId: reg.event_id },
      });
      return { view, confirmedNow: true };
    });

    if (idempotencyKey) {
      // ON CONFLICT DO NOTHING: if two identical retries race, the first stored answer wins.
      await this.prisma.db.$executeRaw`
        INSERT INTO idempotency_keys (user_id, key, scope, request_hash, response_status, response_body)
        VALUES (${user.id}::uuid, ${idempotencyKey}, ${scope}, ${requestHash}, 200, ${JSON.stringify(view)}::jsonb)
        ON CONFLICT (user_id, key) DO NOTHING`;
    }
    if (confirmedNow) this.logger.log({ registrationId, eventId: view.eventId }, "Registration confirmed");
    return view;
  }

  // ───────────────────────────── 4. student cancels ─────────────────────────────

  async cancel(user: AuthUser, registrationId: string, now = new Date()): Promise<MyRegistrationView> {
    return this.prisma.transaction(async (tx) => {
      const reg = await this.lockOwned(tx, registrationId, user.id);
      const view: MyRegistrationView = { id: reg.id, eventId: reg.event_id, status: "CANCELLED", holdExpiresAt: null };
      if (reg.status === "CANCELLED") return view;
      if (reg.status !== "CONFIRMED") {
        throw AppError.conflict(ErrorCode.CONFLICT, "Only confirmed registrations can be cancelled");
      }
      const event = await this.events.findById(reg.event_id, tx);
      if (event && event.startsAt <= now) {
        throw AppError.conflict(ErrorCode.CONFLICT, "The event has already started — registration can't be cancelled");
      }
      const ticket = await this.tickets.findForRegistration(tx, reg.id);
      if (ticket?.checkedInAt) {
        throw AppError.conflict(ErrorCode.CONFLICT, "You've already checked in to this event");
      }
      await tx.registration.update({ where: { id: reg.id }, data: { status: "CANCELLED", cancelledAt: now } });
      await this.events.releaseSeat(tx, reg.event_id);
      await this.audit.record(tx, {
        actorId: user.id,
        action: "registration.cancel",
        entityType: "registration",
        entityId: reg.id,
      });
      return view;
    });
  }

  // ───────────────────────────── reads ─────────────────────────────

  async myRegistration(user: AuthUser, eventId: string, now = new Date()): Promise<MyRegistrationView | null> {
    const reg = await this.prisma.db.registration.findUnique({
      where: { eventId_userId: { eventId, userId: user.id } },
    });
    if (!reg) return null;
    const heldButOver = reg.status === "HELD" && reg.holdExpiresAt !== null && reg.holdExpiresAt <= now;
    return {
      id: reg.id,
      eventId: reg.eventId,
      status: heldButOver ? "EXPIRED" : reg.status,
      holdExpiresAt: reg.status === "HELD" && !heldButOver ? reg.holdExpiresAt!.toISOString() : null,
    };
  }

  async myTickets(user: AuthUser): Promise<TicketView[]> {
    const regs = await this.prisma.db.registration.findMany({
      where: { userId: user.id, status: { in: ["CONFIRMED", "CANCELLED"] } },
      orderBy: { confirmedAt: "desc" },
    });
    if (!regs.length) return [];
    const [events, tickets] = await Promise.all([
      this.events.findManyByIds([...new Set(regs.map((r) => r.eventId))]),
      this.tickets.findByRegistrationIds(regs.map((r) => r.id)),
    ]);
    const eventById = new Map(events.map((e) => [e.id, e]));
    const ticketByReg = new Map(tickets.map((t) => [t.registrationId, t]));

    const views = await Promise.all(
      regs.map(async (r): Promise<TicketView | null> => {
        const event = eventById.get(r.eventId);
        const ticket = ticketByReg.get(r.id);
        if (!event || !ticket) return null;
        const qr = r.status === "CONFIRMED" ? await this.tickets.renderQr(ticket, r.eventId) : null;
        const summary = this.events.toSummary(event);
        return {
          registrationId: r.id,
          ticketId: ticket.id,
          status: r.status,
          qrToken: qr?.qrToken ?? null,
          qrImage: qr?.qrImage ?? null,
          checkedInAt: ticket.checkedInAt?.toISOString() ?? null,
          attendee: { fullName: r.fullName ?? "", email: user.email },
          event: {
            id: summary.id,
            title: summary.title,
            venue: summary.venue,
            startsAt: summary.startsAt,
            endsAt: summary.endsAt,
            posterUrl: summary.posterUrl,
            college: summary.college,
          },
        };
      }),
    );
    // upcoming first
    return views
      .filter((v): v is TicketView => v !== null)
      .sort((a, b) => Date.parse(a.event.startsAt) - Date.parse(b.event.startsAt));
  }

  /** For the host college admin: who registered, plus counts. Students' data is only visible to the host. */
  async forEventAdmin(user: AuthUser, eventId: string): Promise<{ stats: RegistrationStats; items: RegistrantView[] }> {
    await this.events.getOwnEvent(user, eventId); // throws 404 unless the event is theirs
    const regs = await this.prisma.db.registration.findMany({
      where: { eventId, status: { in: ["CONFIRMED", "CANCELLED", "HELD"] } },
      orderBy: { createdAt: "asc" },
    });
    const [tickets, people] = await Promise.all([
      this.tickets.findByRegistrationIds(regs.map((r) => r.id)),
      this.users.findSummaries([...new Set(regs.map((r) => r.userId))]),
    ]);
    const ticketByReg = new Map(tickets.map((t) => [t.registrationId, t]));

    const stats: RegistrationStats = { confirmed: 0, held: 0, checkedIn: 0, cancelled: 0 };
    const items: RegistrantView[] = [];
    for (const r of regs) {
      if (r.status === "HELD") {
        stats.held++;
        continue; // holds are in-progress forms, not registrants
      }
      const checkedInAt = ticketByReg.get(r.id)?.checkedInAt ?? null;
      if (r.status === "CONFIRMED") stats.confirmed++;
      if (r.status === "CANCELLED") stats.cancelled++;
      if (checkedInAt && r.status === "CONFIRMED") stats.checkedIn++;
      const person = people.get(r.userId);
      items.push({
        registrationId: r.id,
        status: r.status,
        fullName: r.fullName,
        email: person?.email ?? "",
        phone: r.phone,
        department: r.department,
        yearOfStudy: r.yearOfStudy,
        studentCollege: person?.collegeName ?? null,
        registeredAt: (r.confirmedAt ?? r.createdAt).toISOString(),
        checkedInAt: checkedInAt?.toISOString() ?? null,
      });
    }
    return { stats, items };
  }

  /** For check-in: the registration behind a ticket. */
  findById(id: string) {
    return this.prisma.db.registration.findUnique({ where: { id } });
  }

  // ───────────────────────────── helpers ─────────────────────────────

  private requireStudent(user: AuthUser) {
    if (!hasRole(user, "STUDENT")) throw AppError.forbidden("Only student accounts can register for events");
  }

  private async lockByEventAndUser(tx: Tx, eventId: string, userId: string): Promise<LockedRegistration | null> {
    const rows = await tx.$queryRaw<LockedRegistration[]>`
      SELECT id, event_id, user_id, status::text AS status, hold_expires_at
      FROM registrations WHERE event_id = ${eventId}::uuid AND user_id = ${userId}::uuid
      FOR UPDATE`;
    return rows[0] ?? null;
  }

  /** Lock a registration that must belong to this user (404 otherwise — don't reveal others' ids). */
  private async lockOwned(tx: Tx, registrationId: string, userId: string): Promise<LockedRegistration> {
    const rows = await tx.$queryRaw<LockedRegistration[]>`
      SELECT id, event_id, user_id, status::text AS status, hold_expires_at
      FROM registrations WHERE id = ${registrationId}::uuid
      FOR UPDATE`;
    const reg = rows[0];
    if (!reg || reg.user_id !== userId) throw AppError.notFound("Registration");
    return reg;
  }

  /**
   * The very first click from one student in two tabs at the same instant: both see "no row yet",
   * both try to INSERT; the UNIQUE(event_id, user_id) constraint rejects one, whose transaction (and
   * seat!) rolls back. We retry it once — the retry finds the other tab's hold and returns it.
   */
  private async retryOnUniqueRace<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === PRISMA_UNIQUE_VIOLATION) {
        return fn();
      }
      throw err;
    }
  }
}
