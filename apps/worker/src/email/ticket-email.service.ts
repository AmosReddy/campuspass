import { Inject, Injectable } from "@nestjs/common";
import type { Logger } from "pino";
import QRCode from "qrcode";
import { signTicketToken } from "@campuspass/shared/server";
import { WORKER_CONFIG, type WorkerConfig } from "../config.js";
import { Database, LOGGER } from "../infra.js";
import { Mailer } from "./mailer.js";
import { renderTicketEmail } from "./ticket-email.js";

export type SendResult = "sent" | "skipped";

/**
 * Sends the QR ticket to the student's registered email. Runs inside a BullMQ job, so if the mail
 * server is down the job fails and BullMQ retries it with exponential backoff — the registration
 * itself is never affected.
 */
@Injectable()
export class TicketEmailService {
  constructor(
    private readonly database: Database,
    private readonly mailer: Mailer,
    @Inject(WORKER_CONFIG) private readonly config: WorkerConfig,
    @Inject(LOGGER) private readonly log: Logger,
  ) {}

  async send(registrationId: string): Promise<SendResult> {
    const reg = await this.database.db.registration.findUnique({
      where: { id: registrationId },
      include: { user: true, ticket: true, event: { include: { college: true } } },
    });
    // Cancelled between confirming and this job running? Then there's nothing to send.
    if (!reg || reg.status !== "CONFIRMED" || !reg.ticket) {
      this.log.info({ registrationId, status: reg?.status }, "Ticket email skipped (not confirmed)");
      return "skipped";
    }

    const token = await signTicketToken(
      { jti: reg.ticket.jti, eventId: reg.eventId, registrationId: reg.id },
      this.config.TICKET_SIGNING_SECRET,
      reg.ticket.issuedAt,
    );
    const qrPng = await QRCode.toBuffer(token, { errorCorrectionLevel: "M", margin: 2, width: 480 });
    const qrCid = `ticket-${reg.ticket.id}@campuspass`;
    const mail = renderTicketEmail({
      attendeeName: reg.fullName ?? reg.user.name,
      eventTitle: reg.event.title,
      collegeName: reg.event.college.name,
      venue: reg.event.venue,
      startsAt: reg.event.startsAt,
      endsAt: reg.event.endsAt,
      ticketsUrl: `${this.config.WEB_ORIGIN}/my-tickets`,
      qrCid,
    });

    await this.mailer.send({
      to: reg.user.email, // always the account's registered email
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
      attachments: [
        { filename: "ticket-qr.png", content: qrPng, contentType: "image/png", cid: qrCid },
      ],
      headers: { "X-CampusPass-Registration": reg.id },
    });
    // Record that THIS ticket (this jti) was emailed. If the ticket was re-issued meanwhile, the
    // jti no longer matches and the new ticket still counts as "not emailed".
    await this.database.db.ticket.updateMany({
      where: { id: reg.ticket.id, jti: reg.ticket.jti },
      data: { emailedAt: new Date() },
    });
    this.log.info({ registrationId, eventId: reg.eventId }, "Ticket email sent");
    return "sent";
  }
}
