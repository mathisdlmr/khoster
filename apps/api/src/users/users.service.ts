import { slugSchema, type SessionUser } from '@khoster/contracts';
import { Injectable, Module } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import { hashPassword } from '../auth/password';
import type { User } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export const toSessionUser = (u: User): SessionUser => ({
  id: u.id,
  email: u.email,
  displayName: u.displayName,
  slug: u.slug,
  role: u.role,
});

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  findById(id: string) {
    return this.prisma.user.findUnique({ where: { id } });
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

@Module({ providers: [UsersService], exports: [UsersService] })
export class UsersModule {}
