/** The parts of the App CR (apps/operator/api/v1alpha1/app_types.go) that tell how a rollout went. */
export interface AppCr {
  metadata: { generation?: number };
  spec: { image: string };
  status?: {
    observedImage?: string;
    conditions?: {
      type: string;
      status: 'True' | 'False' | 'Unknown';
      reason: string;
      message?: string;
      observedGeneration?: number;
    }[];
  };
}

export type Decision = { to: 'LIVE' } | { to: 'DEPLOY_FAILED'; reason: string } | { wait: string };

/** After this long in DEPLOYING, the release has failed (spec: live in under 2 minutes). */
export const DEPLOY_TIMEOUT_MS = 10 * 60 * 1000;

/** Operator reasons that no retry will fix. */
const FATAL: Record<string, string> = {
  RolloutFailed: 'La nouvelle version n’a pas démarré à temps. L’ancienne continue d’être servie.',
  InvalidHostname: 'L’adresse du site est refusée par la plateforme.',
  InvalidNamespace: 'Le site ne peut pas être déployé dans cet espace.',
  Conflict: 'Une autre ressource occupe déjà ce nom dans le cluster.',
};

/**
 * Where a DEPLOYING release stands, from its App CR (undefined: not created yet). `image` is the
 * release image (repository@digest), `since` when it entered DEPLOYING.
 */
export function decideDeployment(
  cr: AppCr | undefined,
  image: string,
  since: Date,
  now: Date,
): Decision {
  const timedOut = now.getTime() - since.getTime() > DEPLOY_TIMEOUT_MS;
  const timeout = (wait: string): Decision =>
    timedOut
      ? { to: 'DEPLOY_FAILED', reason: 'Le déploiement n’a pas abouti en 10 minutes.' }
      : { wait };

  // ArgoCD has not synced the new CR yet (or the tenant's Application is brand new).
  if (!cr) return timeout('App CR not created yet');
  if (cr.spec.image !== image) return timeout('App CR not synced to the release image yet');

  // Only conditions about this generation: a Ready of the previous release says nothing.
  const ready = cr.status?.conditions?.find(
    (c) => c.type === 'Ready' && c.observedGeneration === cr.metadata.generation,
  );
  if (ready?.status === 'True' && cr.status?.observedImage === image) return { to: 'LIVE' };
  if (ready?.status === 'False' && FATAL[ready.reason]) {
    return { to: 'DEPLOY_FAILED', reason: FATAL[ready.reason]! };
  }
  return timeout(ready ? `rollout: ${ready.reason}` : 'operator has not reconciled yet');
}
