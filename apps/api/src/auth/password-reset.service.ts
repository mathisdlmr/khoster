import type { ForgotPasswordRequest, ResetPasswordRequest } from '@khoster/contracts';
import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { CONFIG, type Config } from '../config';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import type { RequestContext } from './auth.service';
import { hashPassword } from './password';
import { RateLimiter } from './rate-limiter';
import { revokeUserSessions } from './sessions';
import { randomToken, sha256 } from './tokens';

const RESET_TTL_MS = 3600 * 1000;
const invalidToken = () =>
  new BadRequestException({
    code: 'RESET_TOKEN_INVALID',
    message: 'This reset link is invalid or has expired',
  });

@Injectable()
export class PasswordResetService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    private readonly limiter: RateLimiter,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  /** Same outcome whether the email exists or not: the caller always answers 204. */
  async request({ email }: ForgotPasswordRequest, ctx: RequestContext): Promise<void> {
    await this.limiter.consume([`reset:email:${email.toLowerCase()}`], 3, 3600);
    await this.limiter.consume([`reset:ip:${ctx.ip}`], 10, 3600);

    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || user.status !== 'ACTIVE') return;

    const token = randomToken();
    await this.prisma.passwordReset.create({
      data: {
        userId: user.id,
        tokenHash: sha256(token),
        expiresAt: new Date(Date.now() + RESET_TTL_MS),
      },
    });
    await this.notifications.sendEmail(user.email, 'passwordReset', {
      resetUrl: `${this.config.WEB_URL}/reset-password/${token}`,
    });
    await this.audit.log({
      actorId: user.id,
      action: 'auth.password_reset_requested',
      targetType: 'user',
      targetId: user.id,
      ip: ctx.ip,
    });
  }

  /** Single use; closes every session of the user. */
  async reset({ token, password }: ResetPasswordRequest, ctx: RequestContext): Promise<void> {
    const reset = await this.prisma.passwordReset.findUnique({
      where: { tokenHash: sha256(token) },
    });
    if (!reset || reset.usedAt || reset.expiresAt <= new Date()) throw invalidToken();

    const passwordHash = await hashPassword(password);
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.passwordReset.updateMany({
        where: { id: reset.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      if (count === 0) throw invalidToken();
      await tx.user.update({ where: { id: reset.userId }, data: { passwordHash } });
      await revokeUserSessions(tx, reset.userId);
    });
    await this.audit.log({
      actorId: reset.userId,
      action: 'auth.password_reset',
      targetType: 'user',
      targetId: reset.userId,
      ip: ctx.ip,
    });
  }
}
