import { Inject, Injectable } from "@nestjs/common";
import type { Queue } from "bullmq";
import type { Logger } from "pino";
import { claimOutboxBatch } from "@campuspass/db";
import { Jobs, OutboxEventType } from "@campuspass/shared";
import { Database, LOGGER } from "../infra.js";
import { EMAIL_QUEUE } from "./queues.js";

/**
 * Outbox relay: moves rows from the `outbox_events` table onto BullMQ queues.
 *
 * Delivery is "at least once": if we crash after queueing but before marking the row processed, the
 * row is queued again on the next poll. Using the outbox row id as the BullMQ jobId makes that
 * harmless — BullMQ ignores a job whose id it already has, so no duplicate emails.
 */
@Injectable()
export class OutboxRelayService {
  constructor(
    private readonly database: Database,
    @Inject(EMAIL_QUEUE) private readonly emailQueue: Queue,
    @Inject(LOGGER) private readonly log: Logger,
  ) {}

  /** Process one batch. Returns how many rows were relayed. */
  async relayOnce(batchSize = 20): Promise<number> {
    return this.database.db.$transaction(
      async (tx) => {
        const rows = await claimOutboxBatch(tx, batchSize);
        const done: string[] = [];
        for (const row of rows) {
          try {
            await this.dispatch(row.type, row.id, row.payload);
            done.push(row.id);
          } catch (err) {
            this.log.error({ err, outboxId: row.id }, "Outbox relay failed for row; will retry");
            await tx.outboxEvent.update({
              where: { id: row.id },
              data: { attempts: { increment: 1 }, lastError: String(err).slice(0, 1000) },
            });
          }
        }
        if (done.length) {
          await tx.outboxEvent.updateMany({
            where: { id: { in: done } },
            data: { processedAt: new Date(), attempts: { increment: 1 } },
          });
        }
        return done.length;
      },
      { timeout: 30_000 },
    );
  }

  private async dispatch(type: string, outboxId: string, payload: unknown): Promise<void> {
    switch (type) {
      case OutboxEventType.REGISTRATION_CONFIRMED: {
        const { registrationId } = payload as { registrationId: string };
        await this.emailQueue.add(
          Jobs.SEND_TICKET_EMAIL,
          { registrationId },
          {
            jobId: `outbox-${outboxId}`,
            attempts: 6,
            backoff: { type: "exponential", delay: 5_000 }, // 5s, 10s, 20s, 40s, 80s
            removeOnComplete: 1000,
            removeOnFail: false, // failed jobs stay in the "failed" list (our dead-letter queue) for inspection
          },
        );
        return;
      }
      case OutboxEventType.CHECKIN_COMPLETED: {
        const { registrationId } = payload as { registrationId: string };
        await this.emailQueue.add(
          Jobs.SEND_WELCOME_EMAIL,
          { registrationId },
          {
            jobId: `outbox-${outboxId}`,
            attempts: 4,
            backoff: { type: "exponential", delay: 5_000 },
            removeOnComplete: 1000,
            removeOnFail: false,
          },
        );
        return;
      }
      default:
        this.log.warn({ type, outboxId }, "Unknown outbox event type — marking processed");
    }
  }
}
