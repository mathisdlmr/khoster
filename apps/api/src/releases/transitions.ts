import type { ReleaseStatus } from '@khoster/contracts';
import { ConflictException } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client';

/** Allowed moves of a release (docs/specs/03-build-pipeline.md, "Cycle de vie d'une release"). */
export const TRANSITIONS: Record<ReleaseStatus, readonly ReleaseStatus[]> = {
  UPLOADED: ['VALIDATING', 'CANCELLED'],
  VALIDATING: ['BUILDING', 'INVALID', 'CANCELLED'],
  BUILDING: ['AWAITING_APPROVAL', 'BUILD_FAILED', 'CANCELLED'],
  AWAITING_APPROVAL: ['APPROVED', 'REJECTED', 'CANCELLED'],
  APPROVED: ['DEPLOYING'],
  DEPLOYING: ['LIVE', 'DEPLOY_FAILED'],
  LIVE: ['SUPERSEDED'],
  SUPERSEDED: [],
  INVALID: [],
  BUILD_FAILED: [],
  REJECTED: [],
  CANCELLED: [],
  DEPLOY_FAILED: [],
};

export const canTransition = (from: ReleaseStatus, to: ReleaseStatus) =>
  TRANSITIONS[from].includes(to);

export class TransitionConflict extends ConflictException {
  constructor(releaseId: string, to: ReleaseStatus) {
    super({ code: 'RELEASE_STATE_CHANGED', message: `Release ${releaseId} cannot move to ${to}` });
  }
}

export interface TransitionOptions {
  /** Shown in the release timeline. */
  message?: string;
  metadata?: Prisma.InputJsonObject;
  /** Columns written along with the status (pr number, failure reason...). */
  data?: Prisma.ReleaseUncheckedUpdateManyInput;
}

/**
 * The only way to change a release status. Conditional on the status the caller read: of two
 * concurrent moves (a job and a cancellation), one wins and the other gets TransitionConflict.
 * Writes the release_events line in the same transaction.
 */
export async function transition(
  db: Prisma.TransactionClient,
  releaseId: string,
  from: ReleaseStatus,
  to: ReleaseStatus,
  options: TransitionOptions = {},
): Promise<void> {
  if (!canTransition(from, to)) {
    throw new Error(`Forbidden release transition ${from} → ${to} (release ${releaseId})`);
  }
  const { count } = await db.release.updateMany({
    where: { id: releaseId, status: from },
    data: { ...options.data, status: to },
  });
  if (count === 0) throw new TransitionConflict(releaseId, to);
  await db.releaseEvent.create({
    data: {
      releaseId,
      fromStatus: from,
      toStatus: to,
      message: options.message,
      metadata: options.metadata ?? {},
    },
  });
}
