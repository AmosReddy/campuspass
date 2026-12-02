import { HttpStatus, Inject, Injectable, Logger } from "@nestjs/common";
import { CHECKIN_OPENS_BEFORE_START_MS, ErrorCode, OutboxEventType, type CheckinResult } from "@campuspass/shared";
import { verifyTicketToken } from "@campuspass/shared/server";
import { APP_CONFIG, type AppConfig } from "../../config/config.js";
import { adminCollegeId, type AuthUser } from "../../common/auth/auth-user.js";
import { AppError } from "../../common/errors/app-error.js";
import { PrismaService } from "../../infra/prisma.service.js";
import { EventsService } from "../events/events.service.js";
import { OutboxService } from "../outbox/outbox.service.js";
import { RegistrationsService } from "../registrations/registrations.service.js";
import { TicketsService } from "../tickets/tickets.service.js";

/**
 * Event-day gate. Checks, in order:
 *  1. the QR signature is genuine (not forged / edited)          → TICKET_INVALID
 *  2. the ticket still exists with that id (not re-issued)        → TICKET_INVALID
 *  3. the event belongs to the scanner's college                  → TICKET_WRONG_COLLEGE
 *     (scanning from an event page: it must be THAT event)         → TICKET_WRONG_EVENT
 *  4. the registration is still confirmed (not cancelled)         → TICKET_CANCELLED
 *  5. we're inside the check-in window (2 h before start → end)   → CHECKIN_NOT_OPEN
 *  6. atomically mark it used — only the first scan wins          → TICKET_ALREADY_USED
 */
@Injectable()
export class CheckinService {
  private readonly logger = new Logger(CheckinService.name);

  constructor(
    private readonly tickets: TicketsService,
    private readonly registrations: RegistrationsService,
    private readonly events: EventsService,
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /**
   * @param opts.eventId when scanning from an event's own page ("Scan event attenders"): only tickets
   *   for THAT event are accepted.
   */
  async checkIn(
    scanner: AuthUser,
    token: string,
    opts: { eventId?: string; now?: Date } = {},
  ): Promise<CheckinResult> {
    const now = opts.now ?? new Date();
    const collegeId = adminCollegeId(scanner);
    if (!collegeId) throw AppError.forbidden("Only college accounts can scan tickets");
    if (opts.eventId) await this.events.getOwnEvent(scanner, opts.eventId); // 404 unless it's their event

    const claims = await verifyTicketToken(token, this.config.TICKET_SIGNING_SECRET);
    const ticket = claims ? await this.tickets.findByJti(claims.jti) : null;
    if (!claims || !ticket || ticket.registrationId !== claims.registrationId) {
      throw this.fail(ErrorCode.TICKET_INVALID, "This QR code is not a valid CampusPass ticket");
    }

    const [registration, event] = await Promise.all([
      this.registrations.findById(ticket.registrationId),
      this.events.findById(claims.eventId),
    ]);
    if (!registration || !event || registration.eventId !== event.id) {
      throw this.fail(ErrorCode.TICKET_INVALID, "This QR code is not a valid CampusPass ticket");
    }
    if (event.collegeId !== collegeId) {
      throw this.fail(ErrorCode.TICKET_WRONG_COLLEGE, "This ticket is for an event at another college", {
        eventTitle: event.title,
        collegeName: event.college.name,
      });
    }
    if (opts.eventId && event.id !== opts.eventId) {
      throw this.fail(ErrorCode.TICKET_WRONG_EVENT, `This ticket is for "${event.title}", not this event`, {
        eventTitle: event.title,
      });
    }
    if (registration.status !== "CONFIRMED" || event.status === "CANCELLED") {
      throw this.fail(ErrorCode.TICKET_CANCELLED, "This registration was cancelled", { eventTitle: event.title });
    }
    const opensAt = new Date(event.startsAt.getTime() - CHECKIN_OPENS_BEFORE_START_MS);
    if (now < opensAt || now > event.endsAt) {
      throw this.fail(ErrorCode.CHECKIN_NOT_OPEN, `Check-in is open from ${opensAt.toISOString()} until the event ends`, {
        opensAt: opensAt.toISOString(),
        closesAt: event.endsAt.toISOString(),
        eventTitle: event.title,
      });
    }

    // The check-in and the "send welcome email" outbox row commit together: a checked-in student
    // always gets the email, and a repeated scan (which changes nothing) never sends a second one.
    const firstScan = await this.prisma.transaction(async (tx) => {
      const updated = await this.tickets.markCheckedIn(ticket.id, scanner.id, now, tx);
      if (updated) {
        await this.outbox.add(tx, OutboxEventType.CHECKIN_COMPLETED, { registrationId: registration.id, ticketId: ticket.id });
      }
      return updated;
    });
    if (!firstScan) {
      const current = await this.tickets.findByJti(claims.jti);
      throw this.fail(ErrorCode.TICKET_ALREADY_USED, "Already verified — this ticket was scanned before", {
        attendeeName: registration.fullName,
        checkedInAt: current?.checkedInAt?.toISOString() ?? null,
      });
    }

    this.logger.log({ ticketId: ticket.id, eventId: event.id }, "Checked in");
    return {
      status: "CHECKED_IN",
      attendeeName: registration.fullName ?? "Attendee",
      eventTitle: event.title,
      checkedInAt: now.toISOString(),
    };
  }

  private fail(code: ErrorCode, message: string, details?: unknown) {
    return new AppError(HttpStatus.UNPROCESSABLE_ENTITY, code, message, details);
  }
}
