import type { AppType } from '../generated/prisma/client';

export interface AppManifest {
  tenant: string;
  app: string;
  type: AppType;
  /** Repository and digest of the image built for the release. */
  imageRef: string;
  imageDigest: string;
  release: number;
  hostname: string;
  /** RUNTIME variables (Next.js). BUILD variables never come here: they are in the image. */
  env?: Record<string, string>;
  /** The app has secrets: the operator mounts its Infisical folder (ADR 0016). */
  secretsRef?: boolean;
}

/** The App CR, same format as khoster-gitops/tenants/test/apps/hello.yaml. Deterministic. */
export function appManifest(m: AppManifest): string {
  // JSON strings are valid YAML: no value can break out of its field.
  const q = JSON.stringify;
  return `apiVersion: khoster.mdlmr.fr/v1alpha1
kind: App
metadata:
  name: ${m.app}
  namespace: tenant-${m.tenant}
spec:
  type: ${m.type.toLowerCase()}
  image: ${q(`${m.imageRef}@${m.imageDigest}`)}
  release: ${m.release}
  hostname: ${q(m.hostname)}
${m.secretsRef ? '  secretsRef: true\n' : ''}${envBlock(m.env ?? {})}`;
}

/** Sorted by name: the same variables always give the same file (no commit when unchanged). */
function envBlock(env: Record<string, string>): string {
  const keys = Object.keys(env).sort();
  if (keys.length === 0) return '';
  // Names match ^[A-Z_][A-Z0-9_]*$ (contracts and CRD): safe unquoted.
  return `  env:\n${keys.map((k) => `    - name: ${k}\n      value: ${JSON.stringify(env[k])}\n`).join('')}`;
}

export const appPath = (tenant: string, app: string) => `tenants/${tenant}/apps/${app}.yaml`;
