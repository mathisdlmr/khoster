import {
  type AdminUser,
  CANCELLABLE_RELEASE_STATUSES,
  slugSchema,
  type SessionUser,
} from '@khoster/contracts';
import { InjectQueue } from '@nestjs/bullmq';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { Queue } from 'bullmq';
import { randomBytes } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/decorators';
import { hashPassword } from '../auth/password';
import { revokeUserSessions } from '../auth/sessions';
import type { User } from '../generated/prisma/client';
import { GitopsService } from '../gitops/gitops.service';
import { InfisicalService } from '../infisical/infisical.service';
import { PrismaService } from '../prisma/prisma.service';
import { RELEASES_QUEUE, releaseJobOptions } from '../releases/releases.queue';
import { transition } from '../releases/transitions';

export const toSessionUser = (u: User): SessionUser => ({
  id: u.id,
  email: u.email,
  displayName: u.displayName,
  slug: u.slug,
  role: u.role,
});

const toAdminUser = (u: User): AdminUser => ({
  ...toSessionUser(u),
  status: u.status,
  createdAt: u.createdAt.toISOString(),
});

/** Suggestion only: "Jean.Dupont-2@x.fr" → "jeandupont2". slugSchema decides what is valid. */
export const slugFromEmail = (email: string) =>
  (email.split('@')[0] ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .replace(/^[0-9]+/, '')
    .slice(0, 20);

@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly gitops: GitopsService,
    private readonly infisical: InfisicalService,
    @InjectQueue(RELEASES_QUEUE) private readonly releases: Queue,
  ) {}

  /**
   * Admin. Right away: the account is disabled and signed out, its waiting releases cancelled,
   * its apps hidden, its secrets deleted. Then delete-account removes the tenant from
   * khoster-gitops (ArgoCD deletes the namespace) and the account row (spec 05).
   */
  async remove(id: string, admin: AuthUser, ip?: string): Promise<void> {
    if (id === admin.id) {
      throw new BadRequestException({
        code: 'CANNOT_CHANGE_SELF',
        message: 'You cannot delete your own account',
      });
    }
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found' });
    if (user.role === 'ADMIN') {
      // An admin's invitations and reviews belong to other accounts' history.
      throw new ConflictException({
        code: 'CANNOT_DELETE_ADMIN',
        message: 'An admin account cannot be deleted',
      });
    }
    const cancelled = await this.prisma.$transaction(async (tx) => {
      const open = await tx.release.findMany({
        where: {
          app: { ownerId: id },
          status: { in: [...CANCELLABLE_RELEASE_STATUSES, 'APPROVED', 'DEPLOYING'] },
        },
      });
      if (open.some((r) => !CANCELLABLE_RELEASE_STATUSES.includes(r.status))) {
        throw new ConflictException({
          code: 'RELEASE_IN_PROGRESS',
          message: 'A release of this account is being deployed',
        });
      }
      for (const r of open) {
        await transition(tx, r.id, r.status, 'CANCELLED', { message: 'Compte supprimé.' });
      }
      await tx.app.updateMany({
        where: { ownerId: id, deletedAt: null },
        data: { deletedAt: new Date() },
      });
      await tx.user.update({ where: { id }, data: { status: 'DISABLED' } });
      await revokeUserSessions(tx, id);
      return open;
    });
    await this.audit.log({
      actorId: admin.id,
      action: 'user.deleted',
      targetType: 'user',
      targetId: id,
      ip,
    });
    if (this.infisical.enabled) {
      await this.infisical.deleteUser(user.slug).catch((err: unknown) => {
        this.logger.error({ err, userId: id }, `Could not delete the secrets of account ${id}`);
      });
    }
    try {
      for (const r of cancelled) {
        await this.releases.add(
          'close-release',
          { releaseId: r.id },
          { ...releaseJobOptions, jobId: `close-release-${r.id}` },
        );
      }
      await this.gitops.deleteAccount(id);
    } catch (err) {
      // ponytail: the account stays disabled until a manual requeue (gitops.deleteAccount).
      this.logger.error({ err, userId: id }, `Could not queue the deletion of account ${id}`);
    }
  }

  findById(id: string) {
    return this.prisma.user.findUnique({ where: { id } });
  }

  async list(): Promise<AdminUser[]> {
    const users = await this.prisma.user.findMany({ orderBy: { createdAt: 'asc' } });
    return users.map(toAdminUser);
  }

  /** Disabling also revokes every session; the access token dies within its 15 min lifetime. */
  async setStatus(
    id: string,
    status: 'ACTIVE' | 'DISABLED',
    admin: AuthUser,
    ip?: string,
  ): Promise<AdminUser> {
    if (id === admin.id) {
      throw new BadRequestException({
        code: 'CANNOT_CHANGE_SELF',
        message: 'You cannot change your own status',
      });
    }
    const user = await this.prisma.user
      .update({ where: { id }, data: { status } })
      .catch((error: unknown) => {
        // P2025: no such user. Anything else (database down...) stays a 500, logged by the filter.
        if ((error as { code?: string }).code !== 'P2025') throw error;
        throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found' });
      });
    if (status === 'DISABLED') await revokeUserSessions(this.prisma, id);
    await this.audit.log({
      actorId: admin.id,
      action: status === 'DISABLED' ? 'user.disabled' : 'user.enabled',
      targetType: 'user',
      targetId: id,
      ip,
    });
    return toAdminUser(user);
  }

  /** First admin, from the CLI. Returns a random password, shown once. */
  async createAdmin(input: { email: string; displayName: string; slug: string }) {
    const slug = slugSchema.safeParse(input.slug);
    if (!slug.success)
      throw new Error(`Invalid slug "${input.slug}": ${slug.error.issues[0]?.message}`);
    const password = randomBytes(18).toString('base64url');
    const user = await this.prisma.user.create({
      data: { ...input, role: 'ADMIN', passwordHash: await hashPassword(password) },
    });
    await this.audit.log({ action: 'user.admin_created', targetType: 'user', targetId: user.id });
    return { user, password };
  }
}
