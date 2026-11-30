import { Body, Controller, Get, HttpCode, Inject, Post, Req, Res } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import type { Request, Response } from "express";
import {
  collegeSignupSchema,
  loginSchema,
  studentSignupSchema,
  type AuthResponse,
  type MeView,
} from "@campuspass/shared";
import type { z } from "zod";
import { APP_CONFIG, type AppConfig } from "../../config/config.js";
import type { AuthUser } from "../../common/auth/auth-user.js";
import { CurrentUser, Public } from "../../common/auth/decorators.js";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe.js";
import { UsersService } from "../users/users.service.js";
import { AuthService, type SessionResult } from "./auth.service.js";

export const REFRESH_COOKIE = "cp_rt";
const AUTH_LIMIT = { default: { limit: 10, ttl: 60_000 } };

@Controller()
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly users: UsersService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Public()
  @Throttle(AUTH_LIMIT)
  @Post("auth/student-signup")
  async studentSignup(
    @Body(new ZodValidationPipe(studentSignupSchema)) body: z.output<typeof studentSignupSchema>,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    return this.withCookie(res, await this.auth.signupStudent(body));
  }

  @Public()
  @Throttle(AUTH_LIMIT)
  @Post("auth/college-signup")
  async collegeSignup(
    @Body(new ZodValidationPipe(collegeSignupSchema)) body: z.output<typeof collegeSignupSchema>,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    return this.withCookie(res, await this.auth.signupCollege(body));
  }

  @Public()
  @Throttle(AUTH_LIMIT)
  @HttpCode(200)
  @Post("auth/login")
  async login(
    @Body(new ZodValidationPipe(loginSchema)) body: z.output<typeof loginSchema>,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    return this.withCookie(res, await this.auth.login(body));
  }

  /** Exchanges the httpOnly refresh cookie for a new access token (and a new rotated cookie). */
  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @HttpCode(200)
  @Post("auth/refresh")
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<AuthResponse> {
    try {
      return this.withCookie(res, await this.auth.refresh(req.cookies?.[REFRESH_COOKIE]));
    } catch (err) {
      this.clearCookie(res);
      throw err;
    }
  }

  @Public()
  @HttpCode(204)
  @Post("auth/logout")
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.auth.logout(req.cookies?.[REFRESH_COOKIE]);
    this.clearCookie(res);
  }

  @Get("me")
  me(@CurrentUser() user: AuthUser): Promise<MeView> {
    return this.users.me(user.id);
  }

  private cookieOptions() {
    return {
      httpOnly: true,
      secure: this.config.isProduction,
      sameSite: "lax" as const,
      path: "/api/v1/auth",
    };
  }

  private withCookie(res: Response, session: SessionResult): AuthResponse {
    res.cookie(REFRESH_COOKIE, session.refreshToken, { ...this.cookieOptions(), expires: session.refreshExpiresAt });
    return session.auth;
  }

  private clearCookie(res: Response) {
    res.clearCookie(REFRESH_COOKIE, this.cookieOptions());
  }
}
