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

/**
 * Template of the reconcile-releases scheduler. BullMQ hands the trace context of a run to the
 * next one: without omitContext, every run since the first joins a single endless trace.
 */
export const RECONCILE_JOB = {
  name: 'reconcile-releases',
  opts: { removeOnComplete: true, removeOnFail: 100, telemetry: { omitContext: true } },
};
