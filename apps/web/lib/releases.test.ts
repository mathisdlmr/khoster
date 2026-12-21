import type { ReleaseEvent, ReleaseStatus } from '@khoster/contracts';
import { describe, expect, it } from 'vitest';
import { timeline } from './releases';

function release(
  path: ReleaseStatus[],
  failureReason: string | null = null,
  reviewComment: string | null = null,
) {
  let previous: ReleaseStatus | null = null;
  const events: ReleaseEvent[] = path.map((toStatus, i) => {
    const event = {
      id: `00000000-0000-4000-8000-00000000000${i}`,
      fromStatus: previous,
      toStatus,
      message: null,
      createdAt: `2026-12-20T10:0${i}:00.000Z`,
    };
    previous = toStatus;
    return event;
  });
  return { status: path.at(-1)!, events, failureReason, reviewComment };
}

const states = (r: ReturnType<typeof release>) => timeline(r).map((s) => s.state);

describe('timeline', () => {
  it('shows the zip received and the check under way', () => {
    expect(states(release(['UPLOADED']))).toEqual(['done', 'todo', 'todo', 'todo', 'todo', 'todo']);
    expect(states(release(['UPLOADED', 'VALIDATING']))).toEqual([
      'done',
      'now',
      'todo',
      'todo',
      'todo',
      'todo',
    ]);
  });

  it('marks the build as the current step, with the time each step was reached', () => {
    const steps = timeline(release(['UPLOADED', 'VALIDATING', 'BUILDING']));
    expect(steps.map((s) => s.state)).toEqual(['done', 'done', 'now', 'todo', 'todo', 'todo']);
    expect(steps[2]!.at).toBe('2026-12-20T10:02:00.000Z');
    expect(steps[3]!.at).toBeUndefined();
  });

  it('waits for the review once built', () => {
    expect(states(release(['UPLOADED', 'VALIDATING', 'BUILDING', 'AWAITING_APPROVAL']))).toEqual([
      'done',
      'done',
      'done',
      'now',
      'todo',
      'todo',
    ]);
  });

  it('fails the check step of an invalid zip, with the reason', () => {
    const steps = timeline(
      release(['UPLOADED', 'VALIDATING', 'INVALID'], 'Il manque un index.html.'),
    );
    expect(steps.map((s) => s.state)).toEqual(['done', 'failed', 'todo', 'todo', 'todo', 'todo']);
    expect(steps[1]!.detail).toBe('Il manque un index.html.');
  });

  it('fails the build step of a failed build', () => {
    expect(states(release(['UPLOADED', 'VALIDATING', 'BUILDING', 'BUILD_FAILED']))).toEqual([
      'done',
      'done',
      'failed',
      'todo',
      'todo',
      'todo',
    ]);
  });

  it('fails the review step of a rejected release, with the admin comment', () => {
    const steps = timeline(
      release(
        ['UPLOADED', 'VALIDATING', 'BUILDING', 'AWAITING_APPROVAL', 'REJECTED'],
        null,
        'Le site affiche une page vide.',
      ),
    );
    expect(steps.map((s) => s.state)).toEqual(['done', 'done', 'done', 'failed', 'todo', 'todo']);
    expect(steps[3]!.detail).toBe('Refusée : Le site affiche une page vide.');
  });

  it('stops a cancelled release where it was', () => {
    const steps = timeline(release(['UPLOADED', 'VALIDATING', 'BUILDING', 'CANCELLED']));
    expect(steps.map((s) => s.state)).toEqual(['done', 'done', 'failed', 'todo', 'todo', 'todo']);
    expect(steps[2]!.detail).toBe('Annulée');
    expect(states(release(['UPLOADED', 'CANCELLED']))).toEqual([
      'done',
      'failed',
      'todo',
      'todo',
      'todo',
      'todo',
    ]);
  });

  it('is all done once live', () => {
    expect(
      states(
        release([
          'UPLOADED',
          'VALIDATING',
          'BUILDING',
          'AWAITING_APPROVAL',
          'APPROVED',
          'DEPLOYING',
          'LIVE',
        ]),
      ),
    ).toEqual(['done', 'done', 'done', 'done', 'done', 'done']);
  });
});
