import type { ActiveSession, AuthResponse, LoginRequest } from '@khoster/contracts';
import { Injectable, Logger, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import type { User } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { toSessionUser } from '../users/users.service';
import { hashPassword, verifyPassword } from './password';
import { RateLimiter } from './rate-limiter';
import { revokeUserSessions } from './sessions';
import { REFRESH_TTL_MS } from './refresh-cookie';
import { randomToken, sha256 } from './tokens';

export interface RequestContext {
  ip?: string;
  userAgent?: string;
}

export interface Session {
  response: AuthResponse;
  /** Raw refresh token: goes into the cookie, never into a log or the database. */
  refreshToken: string;
}

const invalidCredentials = () =>
  new UnauthorizedException({ code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' });
const invalidSession = () =>
  new UnauthorizedException({ code: 'INVALID_SESSION', message: 'Session expired, sign in again' });

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  // Verified when the email is unknown, so response time does not reveal which emails exist.
  private readonly dummyHash = hashPassword('timing-equalizer-not-a-password');

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly audit: AuditService,
    private readonly limiter: RateLimiter,
  ) {}

  async login({ email, password }: LoginRequest, ctx: RequestContext): Promise<Session> {
    await this.limiter.consume([`login:ip:${ctx.ip}`, `login:email:${email.toLowerCase()}`], 5, 60);

    const user = await this.prisma.user.findUnique({ where: { email } });
    const valid = await verifyPassword(user?.passwordHash ?? (await this.dummyHash), password);
    if (!user || !valid || user.status !== 'ACTIVE') {
      this.logger.warn(`Failed login${user ? ` for user ${user.id}` : ''} from ${ctx.ip}`);
      throw invalidCredentials();
    }

    await this.audit.log({
      actorId: user.id,
      action: 'auth.login',
      targetType: 'user',
      targetId: user.id,
      ip: ctx.ip,
    });
    return this.startSession(user, ctx);
  }

  /** New session (new refresh token family): after login or registration. */
  startSession(user: User, ctx: RequestContext): Promise<Session> {
    return this.issueSession(user, randomUUID(), ctx);
  }

  /** Rotation: the presented token is spent; presenting a spent token revokes its whole family. */
  async refresh(rawToken: string, ctx: RequestContext): Promise<Session> {
    const token = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: sha256(rawToken) },
      include: { user: true },
    });
    if (!token) throw invalidSession();

    if (token.revokedAt) {
      // A spent token presented again: stolen cookie or a client bug. Worth a look either way.
      this.logger.warn(`Refresh token reused for user ${token.userId}, session family revoked`);
      await this.revokeFamily(token.familyId);
      await this.audit.log({
        actorId: token.userId,
        action: 'auth.refresh_reused',
        targetType: 'user',
        targetId: token.userId,
        metadata: { familyId: token.familyId },
        ip: ctx.ip,
      });
      throw invalidSession();
    }
    if (token.expiresAt <= new Date() || token.user.status !== 'ACTIVE') throw invalidSession();

    // Conditional update: of two concurrent rotations of the same token, only one wins.
    const { count } = await this.prisma.refreshToken.updateMany({
      where: { id: token.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (count === 0) {
      await this.revokeFamily(token.familyId);
      throw invalidSession();
    }
    return this.issueSession(token.user, token.familyId, ctx);
  }

  /** Revokes the current session. Unknown or missing tokens are ignored (logout is idempotent). */
  async logout(rawToken: string | undefined, ctx: RequestContext): Promise<void> {
    if (!rawToken) return;
    const token = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: sha256(rawToken) },
    });
    if (!token) return;
    await this.revokeFamily(token.familyId);
    await this.audit.log({
      actorId: token.userId,
      action: 'auth.logout',
      targetType: 'user',
      targetId: token.userId,
      ip: ctx.ip,
    });
  }

  async logoutAll(userId: string, ctx: RequestContext): Promise<void> {
    await revokeUserSessions(this.prisma, userId);
    await this.audit.log({
      actorId: userId,
      action: 'auth.logout_all',
      targetType: 'user',
      targetId: userId,
      ip: ctx.ip,
    });
  }

  /** The live sessions of a user, the most recently used first. */
  async sessions(userId: string, rawToken: string | undefined): Promise<ActiveSession[]> {
    // A rotation spends the previous token: a live family has exactly one unrevoked token.
    const live = await this.prisma.refreshToken.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
    });
    const started = await this.prisma.refreshToken.groupBy({
      by: ['familyId'],
      where: { familyId: { in: live.map((t) => t.familyId) } },
      _min: { createdAt: true },
    });
    const currentHash = rawToken ? sha256(rawToken) : undefined;
    return live.map((t) => ({
      id: t.familyId,
      userAgent: t.userAgent,
      signedInAt: (
        started.find((s) => s.familyId === t.familyId)?._min.createdAt ?? t.createdAt
      ).toISOString(),
      lastActiveAt: t.createdAt.toISOString(),
      current: t.tokenHash === currentHash,
    }));
  }

  /** Signs one of the user's devices out. Another user's session is a 404. */
  async revokeSession(userId: string, familyId: string, ctx: RequestContext): Promise<void> {
    const { count } = await this.prisma.refreshToken.updateMany({
      where: { userId, familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (count === 0) {
      throw new NotFoundException({ code: 'SESSION_NOT_FOUND', message: 'Session not found' });
    }
    await this.audit.log({
      actorId: userId,
      action: 'auth.session_revoked',
      targetType: 'user',
      targetId: userId,
      metadata: { familyId },
      ip: ctx.ip,
    });
  }

  private async revokeFamily(familyId: string) {
    await this.prisma.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  private async issueSession(user: User, familyId: string, ctx: RequestContext): Promise<Session> {
    const refreshToken = randomToken();
    await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: sha256(refreshToken),
        familyId,
        expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
        userAgent: ctx.userAgent?.slice(0, 512),
      },
    });
    const accessToken = await this.jwt.signAsync({
      sub: user.id,
      role: user.role,
      slug: user.slug,
    });
    return { response: { accessToken, user: toSessionUser(user) }, refreshToken };
  }
}
