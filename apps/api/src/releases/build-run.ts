import type { Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';
import type { ReleaseNotifier } from '../notifications/release-notifier';
import type { PrismaService } from '../prisma/prisma.service';
import { type RecordBuildJob, releaseJobOptions } from './releases.queue';
import { transition, TransitionConflict } from './transitions';

/** The workflow of khoster-builds that builds a release PR. */
export const BUILD_WORKFLOW = '.github/workflows/build.yaml';

/** Conclusions of a run that will not produce an image. Others (cancelled, skipped) are ignored. */
const FAILED = new Set(['failure', 'timed_out', 'startup_failure']);

export interface BuildRun {
  id: number;
  html_url: string;
  conclusion: string | null;
}

/**
 * What a finished build run means for a BUILDING release: the digest is read by record-build, or
 * the release fails with the run link. Shared by the webhook and reconcile-releases (lost webhook).
 */
export async function recordBuildRun(
  deps: { prisma: PrismaService; queue: Queue; logger: Logger; notifier: ReleaseNotifier },
  releaseId: string,
  run: BuildRun,
): Promise<void> {
  const log = { releaseId, runId: run.id, conclusion: run.conclusion };
  if (run.conclusion === 'success') {
    // The digest is in an artifact: downloaded by the worker, not within GitHub's 10 s timeout.
    const data: RecordBuildJob = { releaseId, runId: run.id, runUrl: run.html_url };
    await deps.queue.add('record-build', data, {
      ...releaseJobOptions,
      jobId: `record-build-${releaseId}-${run.id}`,
    });
    deps.logger.log(log, `Build of release ${releaseId} succeeded`);
  } else if (run.conclusion && FAILED.has(run.conclusion)) {
    try {
      await deps.prisma.$transaction((tx) =>
        transition(tx, releaseId, 'BUILDING', 'BUILD_FAILED', {
          message: 'Le build a échoué : les logs du run disent pourquoi.',
          data: {
            buildRunUrl: run.html_url,
            failureReason: 'Le build a échoué. Consulte les logs du run.',
          },
        }),
      );
    } catch (err) {
      if (!(err instanceof TransitionConflict)) throw err;
      return void deps.logger.log(log, 'Release moved meanwhile, build result ignored');
    }
    deps.logger.log(log, `Build of release ${releaseId} failed`);
    await deps.notifier.notify(releaseId, 'buildFailed');
  } else {
    deps.logger.log(log, 'Build run conclusion ignored');
  }
}
