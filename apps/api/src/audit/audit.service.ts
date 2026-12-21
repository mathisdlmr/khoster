import { type AuditPage, type AuditQuery, auditQuerySchema } from '@khoster/contracts';
import { Controller, Get, Global, Injectable, Module, Query } from '@nestjs/common';
import { Roles } from '../auth/decorators';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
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

  /** Admin. Keyset pagination on the id: uuidv7 sorts by creation time, no offset to drift. */
  async page({ cursor, domain, actorId }: AuditQuery): Promise<AuditPage> {
    const rows = await this.prisma.auditLog.findMany({
      where: {
        ...(cursor && { id: { lt: cursor } }),
        ...(domain && { action: { startsWith: `${domain}.` } }),
        ...(actorId && { actorId }),
      },
      include: { actor: { select: { id: true, slug: true, displayName: true } } },
      orderBy: { id: 'desc' },
      take: PAGE_SIZE + 1,
    });
    const items = rows.slice(0, PAGE_SIZE);
    return {
      items: items.map((r) => ({
        id: r.id,
        action: r.action,
        actor: r.actor,
        targetType: r.targetType,
        targetId: r.targetId,
        metadata: r.metadata as Record<string, unknown>,
        ip: r.ip,
        createdAt: r.createdAt.toISOString(),
      })),
      nextCursor: rows.length > PAGE_SIZE ? items.at(-1)!.id : null,
    };
  }
}

const PAGE_SIZE = 50;

@Roles('ADMIN')
@Controller('audit')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  page(@Query(new ZodValidationPipe(auditQuerySchema)) query: AuditQuery): Promise<AuditPage> {
    return this.audit.page(query);
  }
}

@Global()
@Module({ controllers: [AuditController], providers: [AuditService], exports: [AuditService] })
export class AuditModule {}
