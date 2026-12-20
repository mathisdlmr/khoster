import {
  releaseStatusSchema,
  type ReleaseStatus,
  TERMINAL_RELEASE_STATUSES,
} from '@khoster/contracts';
import { describe, expect, it } from 'vitest';
import { canTransition, TRANSITIONS } from './transitions';

const statuses = releaseStatusSchema.options;

// The full table, spelled out: every pair is either allowed here or refused.
const allowed: [ReleaseStatus, ReleaseStatus][] = [
  ['UPLOADED', 'VALIDATING'],
  ['UPLOADED', 'CANCELLED'],
  ['VALIDATING', 'BUILDING'],
  ['VALIDATING', 'INVALID'],
  ['VALIDATING', 'CANCELLED'],
  ['BUILDING', 'AWAITING_APPROVAL'],
  ['BUILDING', 'BUILD_FAILED'],
  ['BUILDING', 'CANCELLED'],
  ['AWAITING_APPROVAL', 'APPROVED'],
  ['AWAITING_APPROVAL', 'REJECTED'],
  ['AWAITING_APPROVAL', 'CANCELLED'],
  ['APPROVED', 'DEPLOYING'],
  ['DEPLOYING', 'LIVE'],
  ['DEPLOYING', 'DEPLOY_FAILED'],
  ['LIVE', 'SUPERSEDED'],
];
const isAllowed = (from: ReleaseStatus, to: ReleaseStatus) =>
  allowed.some(([f, t]) => f === from && t === to);

describe('release transitions', () => {
  const pairs = statuses.flatMap((from) => statuses.map((to) => [from, to] as const));

  it.each(pairs.filter(([f, t]) => isAllowed(f, t)))('%s → %s is allowed', (from, to) => {
    expect(canTransition(from, to)).toBe(true);
  });

  it.each(pairs.filter(([f, t]) => !isAllowed(f, t)))('%s → %s is refused', (from, to) => {
    expect(canTransition(from, to)).toBe(false);
  });

  it('has no way out of a terminal status', () => {
    for (const status of TERMINAL_RELEASE_STATUSES) expect(TRANSITIONS[status]).toEqual([]);
  });

  it('cannot cancel once approved', () => {
    for (const from of ['APPROVED', 'DEPLOYING', 'LIVE'] as const) {
      expect(canTransition(from, 'CANCELLED')).toBe(false);
    }
  });
});
