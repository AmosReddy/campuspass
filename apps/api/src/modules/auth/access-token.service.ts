import { Inject, Injectable } from "@nestjs/common";
import { SignJWT, jwtVerify } from "jose";
import type { Role } from "@campuspass/shared";
import { APP_CONFIG, type AppConfig } from "../../config/config.js";
import type { AuthUser } from "../../common/auth/auth-user.js";

const ISSUER = "campuspass-api";
const AUDIENCE = "campuspass";

/**
 * Short-lived access tokens (JWT, HS256). They are "stateless": the API checks the signature and
 * expiry without touching the database, which keeps every request fast and lets us run many API
 * instances. Because they can't be revoked, they live only 15 minutes; the refresh token (stored in
 * the DB, revocable) is used to get a new one.
 */
@Injectable()
export class AccessTokenService {
  private readonly key: Uint8Array;

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {
    this.key = new TextEncoder().encode(config.JWT_ACCESS_SECRET);
  }

  get ttlSeconds(): number {
    return this.config.JWT_ACCESS_TTL_SECONDS;
  }

  async sign(user: AuthUser): Promise<string> {
    return new SignJWT({ email: user.email, roles: user.roles, mc: user.memberCollegeId })
      .setProtectedHeader({ alg: "HS256", typ: "JWT" })
      .setSubject(user.id)
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(`${this.config.JWT_ACCESS_TTL_SECONDS}s`)
      .sign(this.key);
  }

  /** Returns the user, or null if the token is invalid/expired. */
  async verify(token: string): Promise<AuthUser | null> {
    try {
      const { payload } = await jwtVerify(token, this.key, {
        issuer: ISSUER,
        audience: AUDIENCE,
        algorithms: ["HS256"],
      });
      if (!payload.sub || typeof payload.email !== "string" || !Array.isArray(payload.roles)) return null;
      return {
        id: payload.sub,
        email: payload.email,
        roles: payload.roles as { role: Role; collegeId: string | null }[],
        memberCollegeId: typeof payload.mc === "string" ? payload.mc : null,
      };
    } catch {
      return null;
    }
  }
}
