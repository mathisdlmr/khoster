import { InjectQueue } from '@nestjs/bullmq';
import { Inject, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { CONFIG, type Config } from '../config';
import { Prisma, type ReleaseStatus } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RELEASES_QUEUE, type RecordBuildJob, releaseJobOptions } from '../releases/releases.queue';
import { canTransition, transition, TransitionConflict } from '../releases/transitions';
import { validSignature } from './signature';

export const BUILD_WORKFLOW = '.github/workflows/build.yaml';

interface WorkflowRunEvent {
  action: string;
  repository: { full_name: string };
  workflow_run: {
    id: number;
    path: string;
    head_branch: string;
    head_sha: string;
    conclusion: string | null;
    html_url: string;
  };
}

interface PullRequestEvent {
  action: string;
  repository: { full_name: string };
  pull_request: { number: number; merged: boolean; head: { ref: string } };
}

export interface Delivery {
  id: string | undefined;
  event: string | undefined;
  signature: string | undefined;
  body: Buffer | undefined;
  payload: unknown;
}

/** Build conclusions that fail the release; others (skipped, neutral...) are left alone. */
const FAILED = new Set(['failure', 'timed_out', 'startup_failure']);

@Injectable()
export class WebhooksService {
  private readonly logger = new Logger(WebhooksService.name);
  private readonly builds: string;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(CONFIG) private readonly config: Config,
    @InjectQueue(RELEASES_QUEUE) private readonly queue: Queue,
  ) {
    this.builds = `${config.GITHUB_OWNER}/${config.GITHUB_BUILDS_REPO}`.toLowerCase();
  }

  async handle(delivery: Delivery): Promise<void> {
    const secret = this.config.GITHUB_WEBHOOK_SECRET;
    if (!secret) {
      this.logger.error('GITHUB_WEBHOOK_SECRET is not set: every webhook is refused');
      throw new UnauthorizedException({ code: 'INVALID_SIGNATURE', message: 'Invalid signature' });
    }
    if (!delivery.body || !validSignature(secret, delivery.body, delivery.signature)) {
      this.logger.warn(
        { deliveryId: delivery.id, event: delivery.event },
        'Webhook with an invalid signature',
      );
      throw new UnauthorizedException({ code: 'INVALID_SIGNATURE', message: 'Invalid signature' });
    }
    if (!delivery.id || !delivery.event) return;

    // A redelivery of a processed webhook is a no-op; one that failed is processed again.
    const record = await this.prisma.webhookDelivery.upsert({
      where: { deliveryId: delivery.id },
      create: { deliveryId: delivery.id, event: delivery.event },
      update: {},
    });
    if (record.processedAt) {
      this.logger.log({ deliveryId: delivery.id }, 'Webhook already processed, ignored');
      return;
    }
    try {
      const dropped = await this.dispatch(delivery.event, delivery.payload);
      if (dropped) {
        this.logger.warn(
          { deliveryId: delivery.id, event: delivery.event, reason: dropped },
          `Webhook dropped: ${dropped}`,
        );
      }
      await this.prisma.webhookDelivery.update({
        where: { id: record.id },
        // A dropped delivery stays unprocessed: redelivered once the configuration is fixed, it runs.
        data: dropped ? { error: dropped } : { processedAt: new Date(), error: null },
      });
    } catch (err) {
      this.logger.error(
        { err, deliveryId: delivery.id, event: delivery.event },
        'Webhook processing failed',
      );
      await this.prisma.webhookDelivery.update({
        where: { id: record.id },
        data: { error: err instanceof Error ? err.message : String(err) },
      });
      throw err;
    }
  }

  /** Returns why an event that should concern Khoster was dropped, if it was. */
  private async dispatch(event: string, payload: unknown): Promise<string | undefined> {
    if (event === 'ping') return;
    const repo = (
      payload as { repository?: { full_name?: string } }
    ).repository?.full_name?.toLowerCase();
    if (event === 'workflow_run' || event === 'pull_request') {
      // Misconfiguration (owner, repo name, App installed elsewhere): warned and replayable.
      if (repo !== this.builds)
        return `${event} from ${repo ?? 'no repository'}, expected ${this.builds}`;
      if (event === 'workflow_run') return this.onWorkflowRun(payload as WorkflowRunEvent);
      await this.onPullRequest(payload as PullRequestEvent);
    }
  }

  private async onWorkflowRun({
    action,
    workflow_run: run,
  }: WorkflowRunEvent): Promise<string | undefined> {
    if (action !== 'completed') return; // requested, in_progress
    if (run.path !== BUILD_WORKFLOW)
      return `workflow_run of ${run.path}, expected ${BUILD_WORKFLOW}`;
    // The head sha ties the run to the commit of the release: a run of an older push is ignored.
    const release = await this.prisma.release.findFirst({
      where: { branch: run.head_branch, headSha: run.head_sha },
    });
    if (!release) {
      this.logger.warn(
        { branch: run.head_branch, runId: run.id },
        'workflow_run for no known release',
      );
      return;
    }
    const log = { releaseId: release.id, runId: run.id, conclusion: run.conclusion };
    if (release.status !== 'BUILDING') {
      this.logger.log(
        { ...log, status: release.status },
        'workflow_run for a release no longer building',
      );
      return;
    }
    if (run.conclusion === 'success') {
      // The digest is in an artifact: downloaded by the worker, not within GitHub's 10 s timeout.
      const data: RecordBuildJob = { releaseId: release.id, runId: run.id, runUrl: run.html_url };
      await this.queue.add('record-build', data, {
        ...releaseJobOptions,
        jobId: `record-build-${release.id}-${run.id}`,
      });
      this.logger.log(log, `Build of release ${release.id} succeeded`);
    } else if (run.conclusion && FAILED.has(run.conclusion)) {
      await this.move(release.id, release.status, 'BUILD_FAILED', {
        message: 'Le build a échoué : les logs du run disent pourquoi.',
        data: {
          buildRunUrl: run.html_url,
          failureReason: 'Le build a échoué. Consulte les logs du run.',
        },
      });
      this.logger.log(log, `Build of release ${release.id} failed`);
    } else {
      this.logger.log(log, 'workflow_run conclusion ignored');
    }
  }

  private async onPullRequest({ action, pull_request: pr }: PullRequestEvent): Promise<void> {
    // Khoster's own merge at approval closes the PR too: merged PRs are never a cancellation.
    if (action !== 'closed' || pr.merged) return;
    const release = await this.prisma.release.findFirst({
      where: { prNumber: pr.number, branch: pr.head.ref },
    });
    if (!release) return;
    await this.move(release.id, release.status, 'CANCELLED', { message: 'PR fermée sur GitHub.' });
  }

  /** Transition if still allowed: webhooks routinely arrive for releases that moved on. */
  private async move(
    releaseId: string,
    from: ReleaseStatus,
    to: ReleaseStatus,
    options: { message: string; data?: Prisma.ReleaseUncheckedUpdateManyInput },
  ): Promise<void> {
    if (!canTransition(from, to)) {
      this.logger.log({ releaseId, from, to }, 'Webhook transition no longer applies, ignored');
      return;
    }
    try {
      await this.prisma.$transaction((tx) => transition(tx, releaseId, from, to, options));
    } catch (err) {
      if (!(err instanceof TransitionConflict)) throw err;
      this.logger.log({ releaseId, to }, 'Release moved meanwhile, webhook ignored');
    }
  }
}
