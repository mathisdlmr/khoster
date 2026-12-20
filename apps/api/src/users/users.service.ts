import { type AdminUser, slugSchema, type SessionUser } from '@khoster/contracts';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/decorators';
import { hashPassword } from '../auth/password';
import { revokeUserSessions } from '../auth/sessions';
import type { User } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';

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
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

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
