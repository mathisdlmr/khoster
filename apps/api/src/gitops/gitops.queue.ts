import type { JobsOptions } from 'bullmq';

/** Every commit to khoster-gitops goes through this queue, one at a time (spec 01). */
export const GITOPS_QUEUE = 'gitops';

export interface CreateTenantJob {
  userId: string;
}

export interface ApproveReleaseJob {
  releaseId: string;
}

export interface DeleteAppJob {
  appId: string;
}

export const gitopsJobOptions: JobsOptions = {
  attempts: 5,
  backoff: { type: 'exponential', delay: 10_000 },
  removeOnComplete: true,
  removeOnFail: { age: 7 * 24 * 3600 },
};
