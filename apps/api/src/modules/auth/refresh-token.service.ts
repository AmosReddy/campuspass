import { createHash, randomBytes, randomUUID } from "node:crypto";
import { Inject, Injectable, Logger } from "@nestjs/common";
import { APP_CONFIG, type AppConfig } from "../../config/config.js";
import { PrismaService } from "../../infra/prisma.service.js";

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

export type RotateResult =
  | { ok: true; userId: string; token: string; expiresAt: Date }
  | { ok: false; reason: "unknown" | "expired" | "reused" };

/**
 * Refresh tokens — long-lived (30 days), stored ONLY as a SHA-256 hash, sent in an httpOnly cookie
 * (JavaScript in the page can't read it, which protects it from XSS).
 *
 * Rotation: every refresh swaps the old token for a new one. If an attacker steals a token and the
 * real user ALSO uses it, one of them presents an already-rotated token → we detect "reuse" and
 * revoke the whole family (every token from that login), logging both out.
 */
@Injectable()
export class RefreshTokenService {
  private readonly logger = new Logger(RefreshTokenService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private expiry(): Date {
    return new Date(Date.now() + this.config.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);
  }

  async issue(userId: string, familyId: string = randomUUID()): Promise<{ token: string; expiresAt: Date }> {
    const token = randomBytes(32).toString("base64url");
    const expiresAt = this.expiry();
    await this.prisma.db.refreshToken.create({ data: { userId, tokenHash: hash(token), familyId, expiresAt } });
    return { token, expiresAt };
  }

  async rotate(token: string): Promise<RotateResult> {
    return this.prisma.transaction(async (tx) => {
      const existing = await tx.refreshToken.findUnique({ where: { tokenHash: hash(token) } });
      if (!existing) return { ok: false, reason: "unknown" } as const;

      // Atomic: only ONE request can revoke a still-valid token, even if two arrive together.
      const revoked = await tx.refreshToken.updateMany({
        where: { id: existing.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      if (revoked.count === 0) {
        this.logger.warn({ userId: existing.userId, familyId: existing.familyId }, "Refresh token reuse detected");
        await tx.refreshToken.updateMany({
          where: { familyId: existing.familyId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        return { ok: false, reason: "reused" } as const;
      }
      if (existing.expiresAt <= new Date()) return { ok: false, reason: "expired" } as const;

      const next = randomBytes(32).toString("base64url");
      const expiresAt = this.expiry();
      await tx.refreshToken.create({
        data: { userId: existing.userId, tokenHash: hash(next), familyId: existing.familyId, expiresAt },
      });
      return { ok: true, userId: existing.userId, token: next, expiresAt } as const;
    });
  }

  async revoke(token: string): Promise<void> {
    const existing = await this.prisma.db.refreshToken.findUnique({ where: { tokenHash: hash(token) } });
    if (!existing) return;
    await this.prisma.db.refreshToken.updateMany({
      where: { familyId: existing.familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}
