import { createParamDecorator, ExecutionContext, SetMetadata } from "@nestjs/common";
import type { Role } from "@campuspass/shared";
import type { AuthUser } from "./auth-user.js";

export const IS_PUBLIC_KEY = "isPublic";
export const ROLES_KEY = "roles";

/** Route works without login (a token is still read if present, e.g. to show college-only events). */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/** Route requires one of these roles. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

/** Injects the logged-in user (or undefined on public routes without a token). */
export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthUser | undefined =>
    ctx.switchToHttp().getRequest<{ user?: AuthUser }>().user,
);
