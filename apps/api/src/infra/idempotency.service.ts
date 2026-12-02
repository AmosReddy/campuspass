import { createHash } from "node:crypto";
import { Global, HttpStatus, Injectable, Module } from "@nestjs/common";
import type { Prisma } from "@campuspass/db";
import { ErrorCode } from "@campuspass/shared";
import { AppError } from "../common/errors/app-error.js";
import type { Tx } from "./prisma.service.js";

export interface IdempotencyRequest {
  userId: string;
  key: string;
  /** What kind of request this key belongs to, e.g. "create-event". */
  scope: string;
  /** The request body — a reused key with a DIFFERENT body is rejected. */
  body: unknown;
}

/**
 * Makes a mutation safe to repeat (double-click, network retry).
 *
 * How: inside the caller's transaction we FIRST insert a row for (user, key). Postgres' unique
 * constraint makes a second request with the same key wait until the first one commits, then its
 * insert does nothing — so it reads the stored answer instead of doing the work again.
 * Because the row and the work commit together, a crash can never leave "work done, key missing".
 */
@Injectable()
export class IdempotencyService {
  async run<T extends object>(tx: Tx, req: IdempotencyRequest, work: () => Promise<T>): Promise<T> {
    const requestHash = createHash("sha256").update(JSON.stringify(req.body)).digest("hex");
    const inserted = await tx.$queryRaw<{ key: string }[]>`
      INSERT INTO idempotency_keys (user_id, key, scope, request_hash, response_status, response_body)
      VALUES (${req.userId}::uuid, ${req.key}, ${req.scope}, ${requestHash}, 0, '{}'::jsonb)
      ON CONFLICT (user_id, key) DO NOTHING
      RETURNING key`;

    if (inserted.length === 0) {
      const previous = await tx.idempotencyKey.findUniqueOrThrow({
        where: { userId_key: { userId: req.userId, key: req.key } },
      });
      if (previous.scope !== req.scope || previous.requestHash !== requestHash) {
        throw new AppError(
          HttpStatus.UNPROCESSABLE_ENTITY,
          ErrorCode.IDEMPOTENCY_KEY_REUSED,
          "This Idempotency-Key was already used for a different request",
        );
      }
      return previous.responseBody as unknown as T;
    }

    const result = await work();
    await tx.idempotencyKey.update({
      where: { userId_key: { userId: req.userId, key: req.key } },
      data: { responseStatus: 200, responseBody: result as unknown as Prisma.InputJsonValue },
    });
    return result;
  }
}

@Global()
@Module({ providers: [IdempotencyService], exports: [IdempotencyService] })
export class IdempotencyModule {}

/** Validates the optional Idempotency-Key header value. */
export function parseIdempotencyKey(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  if (!/^[A-Za-z0-9_-]{8,100}$/.test(raw)) throw AppError.validation("Invalid Idempotency-Key header");
  return raw;
}
