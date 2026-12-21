import { BullModule, InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger, Module, type OnModuleInit } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { GITOPS_QUEUE } from './gitops/gitops.queue';
import { oldestRelease, onScrape, queueJobs, releasesByStatus } from './metrics';
import { NOTIFICATIONS_QUEUE } from './notifications/notifications.queue';
import { PrismaService } from './prisma/prisma.service';
import { RELEASES_QUEUE } from './releases/releases.queue';

const STATES = ['waiting', 'active', 'delayed', 'failed', 'prioritized'] as const;

/**
 * Worker only (a single replica: one series per queue, not one per API pod). Reads the queues and
 * the releases on each scrape, so the values are never stale.
 */
@Injectable()
export class MetricsCollector implements OnModuleInit {
  private readonly logger = new Logger(MetricsCollector.name);
  private readonly queues: Queue[];
  private releasesRun?: Promise<void>;

  constructor(
    private readonly prisma: PrismaService,
    @InjectQueue(RELEASES_QUEUE) releases: Queue,
    @InjectQueue(GITOPS_QUEUE) gitops: Queue,
    @InjectQueue(NOTIFICATIONS_QUEUE) notifications: Queue,
  ) {
    this.queues = [releases, gitops, notifications];
  }

  onModuleInit() {
    // prom-client calls collect() on each scrape, before serialising the gauge.
    onScrape.queues = () => this.collectQueues();
    onScrape.releases = () =>
      (this.releasesRun ??= this.collectReleases().finally(() => {
        this.releasesRun = undefined;
      }));
  }

  async collectQueues(): Promise<void> {
    queueJobs.reset();
    for (const queue of this.queues) {
      const counts = await queue.getJobCounts(...STATES).catch((err: unknown) => {
        this.logger.warn({ err, queue: queue.name }, 'Could not count the jobs of a queue');
        return undefined;
      });
      for (const state of STATES) {
        if (counts) queueJobs.set({ queue: queue.name, state }, counts[state] ?? 0);
      }
    }
  }

  /** ponytail: scans every release on each scrape; fine for hundreds, a summary table past that. */
  async collectReleases(): Promise<void> {
    const rows = await this.prisma.$queryRaw<
      { status: string; n: number; oldest: number | null }[]
    >`
      SELECT r.status::text AS status, count(*)::int AS n,
             EXTRACT(EPOCH FROM now() - min(e.last))::float8 AS oldest
      FROM releases r
      LEFT JOIN LATERAL (
        SELECT max(created_at) AS last FROM release_events WHERE release_id = r.id
      ) e ON true
      GROUP BY r.status`;
    releasesByStatus.reset();
    oldestRelease.reset();
    for (const { status, n, oldest } of rows) {
      releasesByStatus.set({ status }, n);
      if (oldest !== null) oldestRelease.set({ status }, oldest);
    }
  }
}

@Module({
  imports: [
    BullModule.registerQueue(
      { name: RELEASES_QUEUE },
      { name: GITOPS_QUEUE },
      { name: NOTIFICATIONS_QUEUE },
    ),
  ],
  providers: [MetricsCollector],
})
export class MetricsCollectorModule {}
