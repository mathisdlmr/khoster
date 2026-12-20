import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { type CreateTenantJob, GITOPS_QUEUE, gitopsJobOptions } from './gitops.queue';

/** Producer side (api, CLI): the worker commits. */
@Injectable()
export class GitopsService {
  private readonly logger = new Logger(GitopsService.name);

  constructor(@InjectQueue(GITOPS_QUEUE) private readonly queue: Queue) {
    queue.on('error', (err) => this.logger.error({ err }, 'Gitops queue error'));
  }

  /** Idempotent: the job writes the tenant only if it is missing or different. */
  async createTenant(userId: string): Promise<void> {
    const data: CreateTenantJob = { userId };
    // A fixed id: one pending job per user, however often it is requested.
    const jobId = `create-tenant-${userId}`;
    // A failed job is kept a week and would make add() a silent no-op: run it again instead.
    const failed = await this.queue.getJob(jobId);
    if (failed && (await failed.isFailed())) {
      this.logger.log({ jobId, userId }, 'Retrying a failed create-tenant job');
      await failed.retry();
      return;
    }
    await this.queue.add('create-tenant', data, { ...gitopsJobOptions, jobId });
  }
}
