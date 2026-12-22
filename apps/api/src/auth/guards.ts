import type { Role } from '@khoster/contracts';
import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { type AuthUser, IS_PUBLIC, ROLES } from './decorators';
import { PrismaService } from '../prisma/prisma.service';

interface AccessTokenPayload {
  sub: string;
  role: Role;
  slug: string;
}

type AuthRequest = Request & { user?: AuthUser };

/** Global: every route needs a valid access token unless marked @Public(). */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const req = ctx.switchToHttp().getRequest<AuthRequest>();
    const [scheme, token] = (req.headers.authorization ?? '').split(' ');
    if (scheme !== 'Bearer' || !token) throw new UnauthorizedException();
    try {
      const payload = await this.jwt.verifyAsync<AccessTokenPayload>(token);
      req.user = { id: payload.sub, role: payload.role, slug: payload.slug };
    } catch {
      throw new UnauthorizedException({
        code: 'TOKEN_EXPIRED',
        message: 'Access token invalid or expired',
      });
    }
    // A disabled or deleted account keeps its access token up to 15 min: reads are harmless, a
    // write (new app, secret, upload) would outlive the deletion. One indexed read per write.
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      const user = await this.prisma.user.findUnique({
        where: { id: req.user.id },
        select: { status: true },
      });
      if (user?.status !== 'ACTIVE') {
        throw new UnauthorizedException({ code: 'ACCOUNT_DISABLED', message: 'Account disabled' });
      }
    }
    return true;
  }
}

/** Global, after JwtAuthGuard: enforces @Roles(). Ownership checks stay in services. */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (!roles) return true;
    const user = ctx.switchToHttp().getRequest<AuthRequest>().user;
    if (!user || !roles.includes(user.role)) throw new ForbiddenException();
    return true;
  }
}
