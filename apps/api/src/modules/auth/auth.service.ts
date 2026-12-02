import { Inject, Injectable, Logger } from "@nestjs/common";
import argon2 from "argon2";
import { PRISMA_UNIQUE_VIOLATION } from "@campuspass/db";
import {
  emailDomainOf,
  ErrorCode,
  type AuthResponse,
  type collegeSignupSchema,
  type loginSchema,
  type studentSignupSchema,
} from "@campuspass/shared";
import type { z } from "zod";
import { APP_CONFIG, type AppConfig } from "../../config/config.js";
import { PrismaService } from "../../infra/prisma.service.js";
import { AppError } from "../../common/errors/app-error.js";
import { AuditService } from "../audit/audit.service.js";
import { CollegesService } from "../colleges/colleges.service.js";
import { UsersService } from "../users/users.service.js";
import { AccessTokenService } from "./access-token.service.js";
import { RefreshTokenService } from "./refresh-token.service.js";

type StudentSignup = z.output<typeof studentSignupSchema>;
type CollegeSignup = z.output<typeof collegeSignupSchema>;
type Login = z.output<typeof loginSchema>;

export interface SessionResult {
  auth: AuthResponse;
  refreshToken: string;
  refreshExpiresAt: Date;
}

// argon2id: slow-on-purpose password hashing, so stolen hashes are very expensive to crack.
const HASH_OPTIONS = { type: argon2.argon2id } as const;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  /** Used to make "unknown email" take as long as "wrong password" (no user-enumeration by timing). */
  private dummyHash: Promise<string>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UsersService,
    private readonly colleges: CollegesService,
    private readonly audit: AuditService,
    private readonly accessTokens: AccessTokenService,
    private readonly refreshTokens: RefreshTokenService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {
    this.dummyHash = argon2.hash("not-a-real-password", HASH_OPTIONS);
  }

  async signupStudent(input: StudentSignup): Promise<SessionResult> {
    const passwordHash = await argon2.hash(input.password, HASH_OPTIONS);
    const user = await this.uniqueEmail(() =>
      this.prisma.transaction(async (tx) => {
        if (await this.users.isEmailTaken(input.email, tx)) throw this.emailTaken();
        // If the email belongs to a registered college, that IS their college (overrides the dropdown).
        const domainCollege = await this.colleges.findByEmail(input.email, tx);
        let collegeId = domainCollege?.id ?? input.collegeId;
        if (!domainCollege && collegeId && !(await this.colleges.findById(collegeId, tx))) {
          throw AppError.validation("Selected college does not exist");
        }
        collegeId ??= null;
        const created = await this.users.create(tx, {
          name: input.name,
          email: input.email,
          passwordHash,
          collegeId,
          // keep the typed name only when we couldn't link them to a registered college
          unlistedCollegeName: collegeId ? null : (input.collegeName ?? null),
          role: "STUDENT",
          roleCollegeId: null,
        });
        await this.audit.record(tx, { actorId: created.id, action: "user.signup", entityType: "user", entityId: created.id });
        return created;
      }),
    );
    this.logger.log({ userId: user.id }, "Student signed up");
    return this.startSession(user.id);
  }

  async signupCollege(input: CollegeSignup): Promise<SessionResult> {
    const passwordHash = await argon2.hash(input.password, HASH_OPTIONS);
    const status = this.config.COLLEGE_VERIFICATION_ENABLED ? "PENDING" : "ACTIVE";
    // The college's domain is the part of the admin's official email after "@" (public providers are
    // already rejected by the schema). Students with emails on this domain become members.
    const emailDomain = emailDomainOf(input.adminEmail);
    const admin = await this.uniqueEmail(() =>
      this.prisma.transaction(async (tx) => {
        if (await this.colleges.isDomainTaken(emailDomain, tx)) {
          throw AppError.conflict(
            ErrorCode.EMAIL_DOMAIN_TAKEN,
            `A college with @${emailDomain} emails is already registered on CampusPass`,
          );
        }
        if (await this.users.isEmailTaken(input.adminEmail, tx)) throw this.emailTaken();
        const college = await this.colleges.create(tx, {
          name: input.collegeName,
          emailDomain,
          status,
        });
        const user = await this.users.create(tx, {
          name: input.adminName,
          email: input.adminEmail,
          passwordHash,
          collegeId: college.id,
          role: "COLLEGE_ADMIN",
          roleCollegeId: college.id,
        });
        await this.audit.record(tx, {
          actorId: user.id,
          action: "college.signup",
          entityType: "college",
          entityId: college.id,
          data: { status, emailDomain },
        });
        return user;
      }),
    );
    this.logger.log({ userId: admin.id }, "College signed up");
    return this.startSession(admin.id);
  }

  async login(input: Login): Promise<SessionResult> {
    const user = await this.users.findByEmail(input.email);
    const ok = await argon2.verify(user?.passwordHash ?? (await this.dummyHash), input.password);
    if (!user || !ok) {
      throw new AppError(401, ErrorCode.INVALID_CREDENTIALS, "Incorrect email or password");
    }
    return this.startSession(user.id);
  }

  async refresh(refreshToken: string | undefined): Promise<SessionResult> {
    if (!refreshToken) throw AppError.unauthenticated();
    const rotated = await this.refreshTokens.rotate(refreshToken);
    if (!rotated.ok) throw AppError.unauthenticated("Your session has ended — please log in again");
    return this.buildSession(rotated.userId, rotated.token, rotated.expiresAt);
  }

  async logout(refreshToken: string | undefined): Promise<void> {
    if (refreshToken) await this.refreshTokens.revoke(refreshToken);
  }

  private async startSession(userId: string): Promise<SessionResult> {
    const { token, expiresAt } = await this.refreshTokens.issue(userId);
    return this.buildSession(userId, token, expiresAt);
  }

  private async buildSession(userId: string, refreshToken: string, refreshExpiresAt: Date): Promise<SessionResult> {
    const authUser = await this.users.toAuthUser(userId);
    const accessToken = await this.accessTokens.sign(authUser);
    return {
      auth: { accessToken, expiresIn: this.accessTokens.ttlSeconds, user: await this.users.me(userId) },
      refreshToken,
      refreshExpiresAt,
    };
  }

  private emailTaken() {
    return AppError.conflict(ErrorCode.EMAIL_TAKEN, "An account with this email already exists");
  }

  /** Two signups with the same email at the same instant: the DB unique constraint is the final judge. */
  private async uniqueEmail<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      if ((err as { code?: string }).code === PRISMA_UNIQUE_VIOLATION) throw this.emailTaken();
      throw err;
    }
  }
}
