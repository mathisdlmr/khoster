import type { ReleaseDetails, ReleaseStatus } from '@khoster/contracts';

export type Tone = 'ok' | 'info' | 'warn' | 'err' | 'muted';

/** Chip of a release status (07-design-system.md, "Statuts"). */
export const statusMeta: Record<ReleaseStatus, { label: string; tone: Tone; pulse?: boolean }> = {
  UPLOADED: { label: 'Zip reçu', tone: 'info', pulse: true },
  VALIDATING: { label: 'Vérification', tone: 'info', pulse: true },
  BUILDING: { label: 'Build en cours', tone: 'info', pulse: true },
  AWAITING_APPROVAL: { label: 'En attente de relecture', tone: 'warn' },
  APPROVED: { label: 'Approuvée', tone: 'info', pulse: true },
  DEPLOYING: { label: 'Déploiement', tone: 'info', pulse: true },
  LIVE: { label: 'En ligne', tone: 'ok' },
  SUPERSEDED: { label: 'Remplacée', tone: 'muted' },
  INVALID: { label: 'Zip refusé', tone: 'err' },
  BUILD_FAILED: { label: 'Échec du build', tone: 'err' },
  REJECTED: { label: 'Refusée', tone: 'err' },
  CANCELLED: { label: 'Annulée', tone: 'muted' },
  DEPLOY_FAILED: { label: 'Échec du déploiement', tone: 'err' },
};

/** Statuses the platform is still working on: the page polls while one is shown. */
export const isMoving = (status: ReleaseStatus) => statusMeta[status].pulse === true;

export const CANCELLABLE: ReleaseStatus[] = [
  'UPLOADED',
  'VALIDATING',
  'BUILDING',
  'AWAITING_APPROVAL',
];

export type StepKey = 'upload' | 'check' | 'build' | 'review' | 'deploy' | 'live';
export type StepState = 'done' | 'now' | 'failed' | 'todo';
export interface Step {
  key: StepKey;
  title: string;
  state: StepState;
  /** When the step was reached (ISO), if it was. */
  at?: string;
  detail?: string;
}

const STEPS: { key: StepKey; title: string }[] = [
  { key: 'upload', title: 'Zip reçu' },
  { key: 'check', title: 'Archive vérifiée' },
  { key: 'build', title: "Construction de l'image" },
  { key: 'review', title: "Relecture par l'admin" },
  { key: 'deploy', title: 'Déploiement' },
  { key: 'live', title: 'En ligne' },
];

/** Step a status belongs to, and whether that step is finished once the status is reached. */
const position: Record<ReleaseStatus, { step: number; done: boolean }> = {
  UPLOADED: { step: 0, done: true },
  VALIDATING: { step: 1, done: false },
  BUILDING: { step: 2, done: false },
  AWAITING_APPROVAL: { step: 3, done: false },
  APPROVED: { step: 4, done: false },
  DEPLOYING: { step: 4, done: false },
  LIVE: { step: 5, done: true },
  SUPERSEDED: { step: 5, done: true },
  INVALID: { step: 1, done: false },
  BUILD_FAILED: { step: 2, done: false },
  REJECTED: { step: 3, done: false },
  DEPLOY_FAILED: { step: 4, done: false },
  CANCELLED: { step: -1, done: false }, // where it stopped comes from the events
};

const FAILED: ReleaseStatus[] = [
  'INVALID',
  'BUILD_FAILED',
  'REJECTED',
  'DEPLOY_FAILED',
  'CANCELLED',
];

/** The vertical timeline of a release, from its status and its events. */
export function timeline(
  release: Pick<ReleaseDetails, 'status' | 'events' | 'failureReason' | 'reviewComment'>,
): Step[] {
  const reachedAt = new Map<number, string>();
  let before: ReleaseStatus = 'UPLOADED'; // last status before a cancellation
  for (const event of release.events) {
    if (event.toStatus === 'CANCELLED') continue;
    const { step } = position[event.toStatus];
    if (!reachedAt.has(step)) reachedAt.set(step, event.createdAt);
    before = event.toStatus;
  }
  const { status } = release;
  // Cancelled: it stopped in the step under way, or right after a finished one.
  const current =
    status === 'CANCELLED'
      ? position[before].step + (position[before].done ? 1 : 0)
      : position[status].step;
  const finished = status !== 'CANCELLED' && position[status].done;
  const failed = FAILED.includes(status);
  const stopped =
    status === 'CANCELLED'
      ? 'Annulée'
      : status === 'REJECTED' && release.reviewComment
        ? `Refusée : ${release.reviewComment}`
        : (release.failureReason ?? statusMeta[status].label);

  return STEPS.map((step, i) => {
    let state: StepState = 'todo';
    if (i < current || (i === current && finished)) state = 'done';
    else if (i === current) state = failed ? 'failed' : 'now';
    return {
      ...step,
      state,
      at: state === 'todo' ? undefined : reachedAt.get(i),
      detail: state === 'failed' ? stopped : undefined,
    };
  });
}
