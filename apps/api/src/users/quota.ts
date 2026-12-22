import { type AppUsage, type Quota, type QuotaUsage } from '@khoster/contracts';
import { Controller, Get, Injectable, NotFoundException } from '@nestjs/common';
import { CurrentUser } from '../auth/decorators';
import { ActivityService } from '../activity/activity.service';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/decorators';
import { GitopsService } from '../gitops/gitops.service';
import type { User } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';

type QuotaColumns = Pick<
  User,
  'quotaMaxApps' | 'quotaRequestsCpuMillis' | 'quotaRequestsMemoryMi' | 'quotaLimitsMemoryMi'
>;

export const userQuota = (u: QuotaColumns): Quota => ({
  maxApps: u.quotaMaxApps,
  requestsCpuMillis: u.quotaRequestsCpuMillis,
  requestsMemoryMi: u.quotaRequestsMemoryMi,
  limitsMemoryMi: u.quotaLimitsMemoryMi,
});

const MI = 1024 * 1024;
const notFound = () => new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found' });

/**
 * PromQL for one tenant (built by the API alone, spec 05). Pods are `<app>-<hash>-<suffix>`:
 * label_replace gives each series its app. Averages over the last 24 hours.
 */
export function usageQueries(tenant: string) {
  const ns = `namespace="tenant-${tenant}"`;
  const byApp = (expr: string) =>
    `avg_over_time(sum by (app) (label_replace(${expr}, "app", "$1", "pod", "(.+)-[a-z0-9]+-[a-z0-9]+"))[24h:5m])`;
  return {
    used: `sum by (resource) (kube_resourcequota{${ns}, type="used"})`,
    cpu: byApp(`rate(container_cpu_usage_seconds_total{${ns}, container="app"}[5m])`),
    memory: byApp(`container_memory_working_set_bytes{${ns}, container="app"}`),
  };
}

@Injectable()
export class QuotaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly prometheus: ActivityService,
    private readonly gitops: GitopsService,
    private readonly audit: AuditService,
  ) {}

  /** Quota, apps and use of an account; the Prometheus parts are null when it is off. */
  async read(userId: string): Promise<QuotaUsage> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { apps: { where: { deletedAt: null }, orderBy: { createdAt: 'asc' } } },
    });
    if (!user) throw notFound();
    const q = usageQueries(user.slug);
    const [used, cpu, memory] = await Promise.all([
      this.prometheus.instant(q.used),
      this.prometheus.instant(q.cpu),
      this.prometheus.instant(q.memory),
    ]);
    const resource = (name: string) => used?.find((r) => r.labels.resource === name)?.value ?? 0;
    const perApp = (rows: typeof cpu, slug: string) =>
      rows?.find((r) => r.labels.app === slug)?.value;
    const usage: AppUsage[] | null =
      cpu && memory
        ? user.apps.map((app) => {
            const c = perApp(cpu, app.slug);
            const m = perApp(memory, app.slug);
            return {
              id: app.id,
              slug: app.slug,
              name: app.name,
              cpuMillis: c === undefined ? null : c * 1000,
              memoryMi: m === undefined ? null : m / MI,
            };
          })
        : null;
    return {
      quota: userQuota(user),
      apps: user.apps.length,
      used: used
        ? {
            requestsCpuMillis: resource('requests.cpu') * 1000,
            requestsMemoryMi: resource('requests.memory') / MI,
            limitsMemoryMi: resource('limits.memory') / MI,
          }
        : null,
      usage,
    };
  }

  /** Admin: new quota in the database, then the Tenant CR (gitops). */
  async update(userId: string, quota: Quota, admin: AuthUser, ip?: string): Promise<QuotaUsage> {
    const { count } = await this.prisma.user.updateMany({
      where: { id: userId },
      data: {
        quotaMaxApps: quota.maxApps,
        quotaRequestsCpuMillis: quota.requestsCpuMillis,
        quotaRequestsMemoryMi: quota.requestsMemoryMi,
        quotaLimitsMemoryMi: quota.limitsMemoryMi,
      },
    });
    if (count === 0) throw notFound();
    await this.gitops.syncTenant(userId);
    await this.audit.log({
      actorId: admin.id,
      action: 'user.quota_updated',
      targetType: 'user',
      targetId: userId,
      metadata: quota,
      ip,
    });
    return this.read(userId);
  }
}

/** GET /api/quota: the signed-in user's own quota (home page). */
@Controller('quota')
export class QuotaController {
  constructor(private readonly quota: QuotaService) {}

  @Get()
  mine(@CurrentUser() user: AuthUser): Promise<QuotaUsage> {
    return this.quota.read(user.id);
  }
}
