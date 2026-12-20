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
    await this.queue.add('create-tenant', data, {
      ...gitopsJobOptions,
      jobId: `create-tenant-${userId}`,
    });
  }
}
