import { Inject, Injectable } from "@nestjs/common";
import type { Queue } from "bullmq";
import type { Logger } from "pino";
import { findTicketsNeedingEmail } from "@campuspass/db";
import { Jobs } from "@campuspass/shared";
import { WORKER_CONFIG, type WorkerConfig } from "../config.js";
import { Database, LOGGER } from "../infra.js";
import { EMAIL_QUEUE } from "./queues.js";

/**
 * Every few minutes: find confirmed tickets whose QR email never went out and queue it again.
 * The job id is fixed per ticket version (ticket id + jti), so running this repeatedly — or on
 * several workers at once — never queues the same email twice.
 */
@Injectable()
export class TicketEmailResender {
  constructor(
    private readonly database: Database,
    @Inject(EMAIL_QUEUE) private readonly emailQueue: Queue,
    @Inject(WORKER_CONFIG) private readonly config: WorkerConfig,
    @Inject(LOGGER) private readonly log: Logger,
  ) {}

  async requeueMissing(now = new Date()): Promise<number> {
    const missing = await findTicketsNeedingEmail(this.database.db, {
      olderThanMs: this.config.TICKET_EMAIL_RESEND_AFTER_MS,
      now,
    });
    for (const t of missing) {
      await this.emailQueue.add(
        Jobs.SEND_TICKET_EMAIL,
        { registrationId: t.registrationId },
        {
          jobId: `resend-${t.ticketId}-${t.jti}`,
          attempts: 6,
          backoff: { type: "exponential", delay: 5_000 },
          removeOnComplete: 1000,
          removeOnFail: false,
        },
      );
    }
    if (missing.length) this.log.warn({ count: missing.length }, "Re-queued ticket emails that never went out");
    return missing.length;
  }
}
