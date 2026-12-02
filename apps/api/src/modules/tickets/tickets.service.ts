import { randomUUID } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import QRCode from "qrcode";
import type { Ticket } from "@campuspass/db";
import { signTicketToken } from "@campuspass/shared/server";
import { APP_CONFIG, type AppConfig } from "../../config/config.js";
import { PrismaService, type Tx } from "../../infra/prisma.service.js";

/** Owns the `tickets` table: issuing tickets, rendering QR codes, and the one-time check-in update. */
@Injectable()
export class TicketsService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /**
   * Issue (or re-issue) the ticket for a registration, inside the confirming transaction.
   * A fresh `jti` every time means a QR code from an earlier, cancelled registration is dead.
   */
  async issue(tx: Tx, registrationId: string): Promise<Ticket> {
    const jti = randomUUID();
    const issuedAt = new Date();
    return tx.ticket.upsert({
      where: { registrationId },
      create: { registrationId, jti, issuedAt },
      // a re-issued ticket is a new ticket: not checked in, and its email still has to be sent
      update: { jti, issuedAt, checkedInAt: null, checkedInById: null, emailedAt: null },
    });
  }

  findByRegistrationIds(ids: string[]) {
    return this.prisma.db.ticket.findMany({ where: { registrationId: { in: ids } } });
  }

  findForRegistration(tx: Tx, registrationId: string) {
    return tx.ticket.findUnique({ where: { registrationId } });
  }

  findByJti(jti: string) {
    return this.prisma.db.ticket.findUnique({ where: { jti } });
  }

  /** The signed token + a PNG data-URL of the QR code. */
  async renderQr(ticket: Ticket, eventId: string): Promise<{ qrToken: string; qrImage: string }> {
    const qrToken = await signTicketToken(
      { jti: ticket.jti, eventId, registrationId: ticket.registrationId },
      this.config.TICKET_SIGNING_SECRET,
      ticket.issuedAt,
    );
    const qrImage = await QRCode.toDataURL(qrToken, { errorCorrectionLevel: "M", margin: 2, width: 320 });
    return { qrToken, qrImage };
  }

  /**
   * The "check in only once" rule as ONE atomic statement: it only succeeds while checked_in_at is
   * still NULL. Two volunteers scanning the same QR at the same instant → exactly one gets `true`.
   */
  async markCheckedIn(ticketId: string, byUserId: string, now: Date, tx: Tx = this.prisma.db): Promise<boolean> {
    const updated = await tx.$executeRaw`
      UPDATE tickets SET checked_in_at = ${now}, checked_in_by_id = ${byUserId}::uuid
      WHERE id = ${ticketId}::uuid AND checked_in_at IS NULL`;
    return updated === 1;
  }
}
