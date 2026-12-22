import type { Quota } from '@khoster/contracts';

/** Same format as khoster-gitops/tenants/test/tenant.yaml, with the user's quota (pods: apps + 1). */
export function tenantManifest(slug: string, displayName: string, quota: Quota): string {
  // JSON strings are valid YAML: the display name cannot break out of its value.
  return `apiVersion: khoster.mdlmr.fr/v1alpha1
kind: Tenant
metadata:
  name: ${slug}
  annotations:
    argocd.argoproj.io/sync-wave: "-1" # the namespace must exist before the Apps
spec:
  displayName: ${JSON.stringify(displayName)}
  quota:
    requestsCpu: ${quota.requestsCpuMillis}m
    requestsMemory: ${quota.requestsMemoryMi}Mi
    limitsMemory: ${quota.limitsMemoryMi}Mi
    pods: ${quota.maxApps + 1}
`;
}

export const tenantPath = (slug: string) => `tenants/${slug}/tenant.yaml`;
