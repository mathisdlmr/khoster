import { Global, Injectable, Module } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export interface AuditEntry {
  /** Null for system actions. */
  actorId?: string | null;
  /** `<domain>.<verb>`: auth.login, user.invited, release.approved... */
  action: string;
  targetType?: string;
  targetId?: string;
  /** Never a secret, token or password. */
  metadata?: Prisma.InputJsonObject;
  ip?: string;
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async log(entry: AuditEntry): Promise<void> {
    await this.prisma.auditLog.create({ data: entry });
  }
}

@Global()
@Module({ providers: [AuditService], exports: [AuditService] })
export class AuditModule {}
