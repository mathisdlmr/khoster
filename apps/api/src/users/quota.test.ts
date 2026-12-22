import { describe, expect, it } from 'vitest';
import type { ActivityService } from '../activity/activity.service';
import type { AuditService } from '../audit/audit.service';
import type { GitopsService } from '../gitops/gitops.service';
import type { PrismaService } from '../prisma/prisma.service';
import { QuotaService, usageQueries } from './quota';

describe('usageQueries', () => {
  it('pins the tenant namespace and names each series after its app', () => {
    const q = usageQueries('paule');
    expect(q.used).toBe(
      'sum by (resource) (kube_resourcequota{namespace="tenant-paule", type="used"})',
    );
    expect(q.cpu).toContain(
      'container_cpu_usage_seconds_total{namespace="tenant-paule", container="app"}',
    );
    expect(q.cpu).toContain('"app", "$1", "pod", "(.+)-[a-z0-9]+-[a-z0-9]+"');
    expect(q.memory).toContain('[24h:5m]');
  });
});

describe('QuotaService.read', () => {
  const user = {
    slug: 'paule',
    quotaMaxApps: 4,
    quotaRequestsCpuMillis: 250,
    quotaRequestsMemoryMi: 640,
    quotaLimitsMemoryMi: 1280,
    apps: [
      { id: '01a29480-0000-7000-8000-000000000001', slug: 'blog', name: 'Blog' },
      { id: '01a29480-0000-7000-8000-000000000002', slug: 'new', name: 'New' },
    ],
  };
  const prisma = { user: { findUnique: async () => user } } as unknown as PrismaService;
  const service = (answers: Record<string, { labels: Record<string, string>; value: number }[]>) =>
    new QuotaService(
      prisma,
      {
        instant: async (query: string) =>
          query.startsWith('sum by (resource)')
            ? answers.used
            : query.includes('cpu')
              ? answers.cpu
              : answers.memory,
      } as unknown as ActivityService,
      {} as GitopsService,
      {} as AuditService,
    );

  it('converts to mCPU and Mio, per app, with null for an app without data', async () => {
    const usage = await service({
      used: [
        { labels: { resource: 'requests.cpu' }, value: 0.1 },
        { labels: { resource: 'requests.memory' }, value: 268_435_456 },
        { labels: { resource: 'limits.memory' }, value: 536_870_912 },
      ],
      cpu: [{ labels: { app: 'blog' }, value: 0.0002 }],
      memory: [{ labels: { app: 'blog' }, value: 52_428_800 }],
    }).read('u1');
    expect(usage.apps).toBe(2);
    expect(usage.used).toEqual({
      requestsCpuMillis: 100,
      requestsMemoryMi: 256,
      limitsMemoryMi: 512,
    });
    expect(usage.usage).toEqual([
      { id: user.apps[0]!.id, slug: 'blog', name: 'Blog', cpuMillis: 0.2, memoryMi: 50 },
      { id: user.apps[1]!.id, slug: 'new', name: 'New', cpuMillis: null, memoryMi: null },
    ]);
  });
});
