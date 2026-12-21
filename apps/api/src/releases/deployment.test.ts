import { describe, expect, it } from 'vitest';
import { type AppCr, DEPLOY_TIMEOUT_MS, decideDeployment } from './deployment';

const IMAGE = `ghcr.io/acme/khoster-apps/paule-site@sha256:${'b'.repeat(64)}`;
const OLD = `ghcr.io/acme/khoster-apps/paule-site@sha256:${'a'.repeat(64)}`;
const since = new Date('2026-12-21T10:00:00Z');
const at = (ms: number) => new Date(since.getTime() + ms);

function cr(
  ready?: { status: 'True' | 'False'; reason: string; generation?: number },
  options: { image?: string; observedImage?: string } = {},
): AppCr {
  return {
    metadata: { generation: 2 },
    spec: { image: options.image ?? IMAGE },
    status: {
      observedImage: options.observedImage,
      conditions: ready
        ? [{ type: 'Ready', ...ready, observedGeneration: ready.generation ?? 2 }]
        : [],
    },
  };
}

describe('decideDeployment', () => {
  const cases: [string, AppCr | undefined, number, ReturnType<typeof decideDeployment>][] = [
    [
      'ready on the release image',
      cr({ status: 'True', reason: 'DeploymentAvailable' }, { observedImage: IMAGE }),
      30_000,
      { to: 'LIVE' },
    ],
    [
      'ready, but still serving the previous image',
      cr({ status: 'True', reason: 'DeploymentAvailable' }, { observedImage: OLD }),
      30_000,
      { wait: 'rollout: DeploymentAvailable' },
    ],
    [
      'ready from the previous generation',
      cr(
        { status: 'True', reason: 'DeploymentAvailable', generation: 1 },
        { observedImage: IMAGE },
      ),
      30_000,
      { wait: 'operator has not reconciled yet' },
    ],
    [
      'rolling out',
      cr({ status: 'False', reason: 'RollingOut' }),
      30_000,
      { wait: 'rollout: RollingOut' },
    ],
    [
      'rollout failed',
      cr({ status: 'False', reason: 'RolloutFailed' }),
      30_000,
      {
        to: 'DEPLOY_FAILED',
        reason: 'La nouvelle version n’a pas démarré à temps. L’ancienne continue d’être servie.',
      },
    ],
    [
      'rollout failed on the previous generation',
      cr({ status: 'False', reason: 'RolloutFailed', generation: 1 }),
      30_000,
      { wait: 'operator has not reconciled yet' },
    ],
    [
      'hostname refused by the operator',
      cr({ status: 'False', reason: 'InvalidHostname' }),
      30_000,
      { to: 'DEPLOY_FAILED', reason: 'L’adresse du site est refusée par la plateforme.' },
    ],
    [
      'a transient reconcile error',
      cr({ status: 'False', reason: 'ReconcileError' }),
      30_000,
      { wait: 'rollout: ReconcileError' },
    ],
    ['CR not created yet', undefined, 30_000, { wait: 'App CR not created yet' }],
    [
      'CR still on the previous image (ArgoCD not synced)',
      cr(undefined, { image: OLD }),
      30_000,
      { wait: 'App CR not synced to the release image yet' },
    ],
    [
      'CR absent after the timeout',
      undefined,
      DEPLOY_TIMEOUT_MS + 1,
      { to: 'DEPLOY_FAILED', reason: 'Le déploiement n’a pas abouti en 10 minutes.' },
    ],
    [
      'still rolling out after the timeout',
      cr({ status: 'False', reason: 'RollingOut' }),
      DEPLOY_TIMEOUT_MS + 1,
      { to: 'DEPLOY_FAILED', reason: 'Le déploiement n’a pas abouti en 10 minutes.' },
    ],
  ];

  it.each(cases)('%s', (_name, appCr, elapsed, expected) => {
    expect(decideDeployment(appCr, IMAGE, since, at(elapsed))).toEqual(expected);
  });
});
