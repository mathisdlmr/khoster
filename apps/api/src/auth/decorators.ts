import type { Role } from '@khoster/contracts';
import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';

/** Identity carried by the access token. */
export interface AuthUser {
  id: string;
  role: Role;
  slug: string;
}

export const IS_PUBLIC = 'isPublic';
/** Opt out of the global JwtAuthGuard. Every public route is listed in 05-security.md. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

export const ROLES = 'roles';
export const Roles = (...roles: Role[]) => SetMetadata(ROLES, roles);

export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AuthUser => ctx.switchToHttp().getRequest().user,
);
