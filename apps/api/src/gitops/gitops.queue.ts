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

export interface SyncAppJob {
  appId: string;
}

export interface DeleteAccountJob {
  userId: string;
}

/**
 * delete-account waits for the close-release jobs of the account (PRs, zips): once the user row
 * is gone, they would find nothing to clean up. ponytail: a fixed delay, not a real dependency.
 */
export const DELETE_ACCOUNT_DELAY_MS = 5 * 60_000;

export const gitopsJobOptions: JobsOptions = {
  attempts: 5,
  backoff: { type: 'exponential', delay: 10_000 },
  removeOnComplete: true,
  removeOnFail: { age: 7 * 24 * 3600 },
};
