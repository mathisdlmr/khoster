import { getQueueToken } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import request from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { startTestApp } from '../test/app';
import { MetricsCollector } from './metrics.collector';
import { registry } from './metrics';
import { RELEASES_QUEUE } from './releases/releases.queue';
import { transition } from './releases/transitions';

let t: Awaited<ReturnType<typeof startTestApp>>;

beforeAll(async () => {
  t = await startTestApp();
}, 120_000);
afterAll(() => t?.stop());

it('times API requests by route pattern, never by raw URL', async () => {
  const id = '00000000-0000-7000-8000-00000000abcd';
  await request(t.http).get(`/api/apps/${id}`).expect(401);
  await request(t.http).get('/api/nowhere/secret-token').expect(404);
  const text = await registry.getSingleMetricAsString('khoster_http_request_duration_seconds');
  expect(text).toContain('route="/api/apps/:id",status="401"');
  expect(text).toContain('route="*path",status="404"'); // Nest's catch-all
  expect(text).not.toContain(id);
  expect(text).not.toContain('secret-token');
});

it('counts the jobs of each queue and the releases by status on scrape', async () => {
  const queue = t.app.get<Queue>(getQueueToken(RELEASES_QUEUE));
  await queue.add('metrics-probe', {}, { delay: 60_000, jobId: 'metrics-probe' });
  const owner = await t.prisma.user.create({
    data: { email: 'metrics@example.com', slug: 'metrics', displayName: 'm', passwordHash: 'x' },
  });
  const app = await t.prisma.app.create({
    data: {
      ownerId: owner.id,
      slug: 'site',
      name: 'Site',
      type: 'STATIC',
      hostname: 'site-metrics.example',
    },
  });
  const release = await t.prisma.release.create({
    data: { appId: app.id, number: 1, status: 'BUILDING', createdBy: owner.id },
  });
  await t.prisma.releaseEvent.create({
    data: {
      releaseId: release.id,
      toStatus: 'BUILDING',
      message: 'Build',
      createdAt: new Date(Date.now() - 600_000),
    },
  });

  const collector = new MetricsCollector(t.prisma, queue, queue, queue);
  collector.onModuleInit();
  const text = await registry.metrics();
  expect(text).toMatch(/khoster_queue_jobs\{queue="releases",state="delayed"\} [1-9]/);
  expect(text).toContain('khoster_releases{status="BUILDING"} 1');
  const age = Number(
    /khoster_release_oldest_seconds\{status="BUILDING"\} ([\d.]+)/.exec(text)?.[1],
  );
  expect(age).toBeGreaterThan(590);
  await queue.remove('metrics-probe');

  // Leaving BUILDING observes the 10 minutes spent in it.
  await t.prisma.$transaction((tx) => transition(tx, release.id, 'BUILDING', 'BUILD_FAILED'));
  const phases = await registry.getSingleMetricAsString('khoster_release_phase_duration_seconds');
  expect(phases).toContain(
    'khoster_release_phase_duration_seconds_bucket{le="300",phase="building"} 0',
  );
  expect(phases).toContain(
    'khoster_release_phase_duration_seconds_bucket{le="900",phase="building"} 1',
  );
});
