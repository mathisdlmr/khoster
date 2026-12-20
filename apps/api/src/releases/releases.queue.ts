import type { JobsOptions } from 'bullmq';

export const RELEASES_QUEUE = 'releases';

/** process-upload: validate the zip and open the PR. close-release: clean up a cancelled release. */
export interface ReleaseJob {
  releaseId: string;
}

export const releaseJobOptions: JobsOptions = {
  attempts: 3,
  backoff: { type: 'exponential', delay: 10_000 },
  removeOnComplete: true,
  removeOnFail: { age: 7 * 24 * 3600 },
};

/** record-build: the build succeeded, read the digest artifact of the run. */
export interface RecordBuildJob extends ReleaseJob {
  runId: number;
  runUrl: string;
}
