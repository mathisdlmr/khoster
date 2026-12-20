/** Same format as khoster-gitops/tenants/test/tenant.yaml. The quota is the operator's default. */
export function tenantManifest(slug: string, displayName: string): string {
  // JSON strings are valid YAML: the display name cannot break out of its value.
  return `apiVersion: khoster.mdlmr.fr/v1alpha1
kind: Tenant
metadata:
  name: ${slug}
  annotations:
    argocd.argoproj.io/sync-wave: "-1" # the namespace must exist before the Apps
spec:
  displayName: ${JSON.stringify(displayName)}
`;
}

export const tenantPath = (slug: string) => `tenants/${slug}/tenant.yaml`;
