import { InjectQueue } from '@nestjs/bullmq';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { ClusterService } from '../cluster/cluster.service';
import { CONFIG, type Config } from '../config';
import type { Prisma } from '../generated/prisma/client';
import { GitHubService } from '../github/github.service';
import { GitopsService } from '../gitops/gitops.service';
import { ReleaseNotifier } from '../notifications/release-notifier';
import { PrismaService } from '../prisma/prisma.service';
import { recordBuildRun } from './build-run';
import { decideDeployment } from './deployment';
import { RELEASES_QUEUE } from './releases.queue';
import { transition, TransitionConflict } from './transitions';

/** How often reconcile-releases runs: far below the 2 minutes of the PRD. */
export const RECONCILE_EVERY_MS = 15_000;
/** An approval whose job never ran (queueing failed) or ran out of attempts. */
const APPROVED_STALE_MS = 60_000;
/** A build that finished without its webhook reaching us. The workflow times out at 30 min. */
const BUILDING_STALE_MS = 15 * 60_000;

const include = {
  app: { select: { id: true, slug: true, owner: { select: { slug: true } } } },
} satisfies Prisma.ReleaseInclude;
type Row = Prisma.ReleaseGetPayload<{ include: typeof include }>;

/**
 * The repeatable job reconcile-releases. Moves DEPLOYING releases from the App CR status, queues
 * approvals again and catches up on lost build webhooks. Every move is a conditional transition:
 * two passes at once, or a pass racing a webhook, cannot apply anything twice.
 */
@Injectable()
export class ReleaseReconciler {
  private readonly logger = new Logger(ReleaseReconciler.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly cluster: ClusterService,
    private readonly github: GitHubService,
    private readonly gitops: GitopsService,
    @Inject(CONFIG) private readonly config: Config,
    @InjectQueue(RELEASES_QUEUE) private readonly queue: Queue,
    private readonly notifier: ReleaseNotifier,
  ) {}

  async reconcile(now = new Date()): Promise<void> {
    const releases = await this.prisma.release.findMany({
      where: {
        status: { in: ['DEPLOYING', 'APPROVED', 'BUILDING'] },
        app: { deletedAt: null },
      },
      include,
    });
    for (const release of releases) {
      const age = now.getTime() - release.updatedAt.getTime();
      try {
        if (release.status === 'DEPLOYING') await this.deploying(release, now);
        else if (release.status === 'APPROVED' && age > APPROVED_STALE_MS)
          await this.gitops.approveRelease(release.id);
        else if (release.status === 'BUILDING' && age > BUILDING_STALE_MS)
          await this.building(release);
      } catch (err) {
        // One release must not hold the others: the next pass tries it again.
        this.logger.warn(
          { err, releaseId: release.id, status: release.status },
          `reconcile-releases: release ${release.id} (${release.status}) failed, retried next pass`,
        );
      }
    }
  }

  private async deploying(release: Row, now: Date): Promise<void> {
    if (!this.config.CLUSTER_CHECKS) return; // no cluster to read (dev)
    const image = `${release.imageRef}@${release.imageDigest}`;
    const cr = await this.cluster.getApp(`tenant-${release.app.owner.slug}`, release.app.slug);
    // updatedAt: nothing writes a DEPLOYING release but its transitions.
    const decision = decideDeployment(cr, image, release.updatedAt, now);
    if ('wait' in decision) return;
    if (decision.to === 'LIVE') return this.live(release);
    const moved = await this.move(() =>
      this.prisma.$transaction((tx) =>
        transition(tx, release.id, 'DEPLOYING', 'DEPLOY_FAILED', {
          message: decision.reason,
          data: { failureReason: decision.reason },
        }),
      ),
    );
    if (!moved) return;
    this.logger.warn({ releaseId: release.id, reason: decision.reason }, 'Release deploy failed');
    await this.notifier.notify(release.id, 'deployFailed');
  }

  /** DEPLOYING → LIVE; the previous LIVE release of the app → SUPERSEDED, in one transaction. */
  private async live(release: Row): Promise<void> {
    const moved = await this.move(() =>
      this.prisma.$transaction(async (tx) => {
        const previous = await tx.release.findFirst({
          where: { appId: release.appId, status: 'LIVE' },
        });
        if (previous) {
          await transition(tx, previous.id, 'LIVE', 'SUPERSEDED', {
            message: `Remplacée par la release ${release.number}.`,
          });
        }
        await transition(tx, release.id, 'DEPLOYING', 'LIVE', { message: 'Le site est en ligne.' });
        await tx.app.update({
          where: { id: release.appId },
          data: { currentReleaseId: release.id },
        });
      }),
    );
    if (!moved) return;
    this.logger.log({ releaseId: release.id }, `Release ${release.id} is live`);
    await this.notifier.notify(release.id, 'live');
  }

  /** The webhook of a finished run may have been lost: ask GitHub for the run of the release head. */
  private async building(release: Row): Promise<void> {
    if (!release.headSha) return;
    const { data } = await this.github.octokit.rest.actions.listWorkflowRuns({
      ...this.github.builds,
      workflow_id: 'build.yaml',
      head_sha: release.headSha,
      per_page: 5,
    });
    const run = data.workflow_runs.find((r) => r.status === 'completed');
    if (!run) return; // still running, or not started yet
    this.logger.warn(
      { releaseId: release.id, runId: run.id },
      'Build finished without its webhook, catching up',
    );
    await recordBuildRun(
      { prisma: this.prisma, queue: this.queue, logger: this.logger, notifier: this.notifier },
      release.id,
      run,
    );
  }

  /** False when another actor moved the release first. */
  private async move(apply: () => Promise<unknown>): Promise<boolean> {
    try {
      await apply();
      return true;
    } catch (err) {
      if (!(err instanceof TransitionConflict)) throw err;
      this.logger.log('Release moved meanwhile, reconcile step skipped');
      return false;
    }
  }
}
