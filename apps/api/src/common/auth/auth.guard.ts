import { CanActivate, ExecutionContext, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request } from "express";
import type { Role } from "@campuspass/shared";
import { AccessTokenService } from "../../modules/auth/access-token.service.js";
import { AppError } from "../errors/app-error.js";
import type { AuthUser } from "./auth-user.js";
import { IS_PUBLIC_KEY, ROLES_KEY } from "./decorators.js";

/**
 * Runs before EVERY route (registered globally), so no endpoint can be forgotten:
 *  1. Reads "Authorization: Bearer <token>" if present and attaches the user to the request.
 *  2. Routes are private by default — only @Public() routes work without a valid token.
 *  3. If the route has @Roles(...), the user must hold one of them (RBAC).
 * Scope checks (e.g. "admin of THIS college") happen in the services, where the data is.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: AccessTokenService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (ctx.getType() !== "http") return true;
    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const targets = [ctx.getHandler(), ctx.getClass()];
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets) ?? false;

    const header = req.headers.authorization;
    if (header?.startsWith("Bearer ")) {
      const user = await this.tokens.verify(header.slice(7));
      if (user) req.user = user;
      else if (!isPublic) throw AppError.unauthenticated("Your session has expired — please log in again");
    }

    if (isPublic) return true;
    if (!req.user) throw AppError.unauthenticated();

    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, targets);
    if (roles?.length && !req.user.roles.some((r) => roles.includes(r.role))) {
      throw AppError.forbidden();
    }
    return true;
  }
}
