import { Global, Injectable, Module } from "@nestjs/common";
import type { Prisma } from "@campuspass/db";
import type { Tx } from "../../infra/prisma.service.js";

export interface AuditEntry {
  actorId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  data?: Prisma.InputJsonValue;
}

/**
 * Append-only audit log. Always written inside the caller's transaction, so the log entry exists
 * if and only if the action really happened.
 */
@Injectable()
export class AuditService {
  async record(tx: Tx, entry: AuditEntry): Promise<void> {
    await tx.auditLog.create({ data: entry });
  }
}

@Global()
@Module({ providers: [AuditService], exports: [AuditService] })
export class AuditModule {}
