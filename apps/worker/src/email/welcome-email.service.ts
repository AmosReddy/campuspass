import { Inject, Injectable } from "@nestjs/common";
import type { Logger } from "pino";
import { Database, LOGGER } from "../infra.js";
import { Mailer } from "./mailer.js";
import { renderWelcomeEmail } from "./ticket-email.js";

/** "Welcome to <event>" — queued by the outbox when a ticket is scanned at the gate. */
@Injectable()
export class WelcomeEmailService {
  constructor(
    private readonly database: Database,
    private readonly mailer: Mailer,
    @Inject(LOGGER) private readonly log: Logger,
  ) {}

  async send(registrationId: string): Promise<"sent" | "skipped"> {
    const reg = await this.database.db.registration.findUnique({
      where: { id: registrationId },
      include: { user: true, ticket: true, event: { include: { college: true } } },
    });
    if (!reg?.ticket?.checkedInAt) {
      this.log.info({ registrationId }, "Welcome email skipped (not checked in)");
      return "skipped";
    }
    const mail = renderWelcomeEmail({
      attendeeName: reg.fullName ?? reg.user.name,
      eventTitle: reg.event.title,
      collegeName: reg.event.college.name,
      venue: reg.event.venue,
      startsAt: reg.event.startsAt,
      endsAt: reg.event.endsAt,
    });
    await this.mailer.send({ to: reg.user.email, ...mail, headers: { "X-CampusPass-Registration": reg.id } });
    this.log.info({ registrationId, eventId: reg.eventId }, "Welcome email sent");
    return "sent";
  }
}
