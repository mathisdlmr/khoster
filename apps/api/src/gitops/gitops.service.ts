import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';
import {
  type ApproveReleaseJob,
  type CreateTenantJob,
  DELETE_ACCOUNT_DELAY_MS,
  type DeleteAccountJob,
  type DeleteAppJob,
  GITOPS_QUEUE,
  type SyncAppJob,
  gitopsJobOptions,
} from './gitops.queue';

/** Producer side (api, CLI): the worker commits. */
@Injectable()
export class GitopsService {
  private readonly logger = new Logger(GitopsService.name);

  constructor(@InjectQueue(GITOPS_QUEUE) private readonly queue: Queue) {
    queue.on('error', (err) => this.logger.error({ err }, 'Gitops queue error'));
  }

  /** Idempotent: the job writes the tenant only if it is missing or different. */
  createTenant(userId: string): Promise<void> {
    return this.addOnce('create-tenant', `create-tenant-${userId}`, { userId });
  }

  /** Rewrites the tenant after a quota change. No fixed id, like syncApp. */
  async syncTenant(userId: string): Promise<void> {
    await this.queue.add('create-tenant', { userId } satisfies CreateTenantJob, gitopsJobOptions);
  }

  /** Merge, tag and App CR of a release the admin approved (APPROVED → DEPLOYING). */
  approveRelease(releaseId: string): Promise<void> {
    return this.addOnce('approve-release', `approve-release-${releaseId}`, { releaseId });
  }

  /**
   * Rewrites the App CR of a deployed app with its current variables. No fixed id: a change made
   * while a sync runs gets its own job, which reads the database again.
   */
  async syncApp(appId: string): Promise<void> {
    await this.queue.add('sync-app', { appId } satisfies SyncAppJob, gitopsJobOptions);
  }

  /** Removes the App CR of a deleted app: ArgoCD prunes it, the operator's objects go with it. */
  deleteApp(appId: string): Promise<void> {
    return this.addOnce('delete-app', `delete-app-${appId}`, { appId });
  }

  /** Removes the tenant from khoster-gitops (ArgoCD deletes its namespace), then the account. */
  deleteAccount(userId: string): Promise<void> {
    return this.addOnce(
      'delete-account',
      `delete-account-${userId}`,
      { userId },
      DELETE_ACCOUNT_DELAY_MS,
    );
  }

  /** A fixed id: one pending job per target, however often it is requested. */
  private async addOnce(
    name: string,
    jobId: string,
    data: CreateTenantJob | ApproveReleaseJob | DeleteAppJob | DeleteAccountJob,
    delay?: number,
  ): Promise<void> {
    // A failed job is kept a week and would make add() a silent no-op: run it again instead.
    const failed = await this.queue.getJob(jobId);
    if (failed && (await failed.isFailed())) {
      this.logger.log({ jobId }, `Retrying a failed ${name} job`);
      await failed.retry();
      return;
    }
    await this.queue.add(name, data, { ...gitopsJobOptions, jobId, delay });
  }
}
