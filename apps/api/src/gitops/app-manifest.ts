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
`;
}

export const appPath = (tenant: string, app: string) => `tenants/${tenant}/apps/${app}.yaml`;
