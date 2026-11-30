import { Global, Injectable, Module } from "@nestjs/common";
import type { Prisma } from "@campuspass/db";
import type { OutboxEventType } from "@campuspass/shared";
import type { Tx } from "../../infra/prisma.service.js";

/**
 * Transactional outbox — the "write it down in the same transaction" pattern.
 *
 * Problem: after confirming a registration we must send the ticket email. If we commit and THEN put
 * a job on the queue, a crash in between means the student never gets their ticket.
 * Fix: write an outbox row in the SAME transaction as the registration. The worker's relay reads
 * unprocessed rows and queues them. Either both the registration and the outbox row exist, or neither.
 */
@Injectable()
export class OutboxService {
  async add(tx: Tx, type: OutboxEventType, payload: Prisma.InputJsonValue): Promise<void> {
    await tx.outboxEvent.create({ data: { type, payload } });
  }
}

@Global()
@Module({ providers: [OutboxService], exports: [OutboxService] })
export class OutboxModule {}
