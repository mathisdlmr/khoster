import { describe, expect, it } from 'vitest';
import { appManifest, appPath } from './app-manifest';

// Patterns of the App CRD (apps/operator/api/v1alpha1/app_types.go).
const IMAGE = /^[^@\s]+@sha256:[a-f0-9]{64}$/;
const HOSTNAME = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.mdlmr\.fr$/;

describe('appManifest', () => {
  const digest = `sha256:${'a'.repeat(64)}`;
  const manifest = appManifest({
    tenant: 'paule',
    app: 'recettes',
    type: 'REACT',
    imageRef: 'ghcr.io/acme/khoster-apps/paule-recettes',
    imageDigest: digest,
    release: 3,
    hostname: 'recettes-paule.mdlmr.fr',
  });

  it('writes an App CR the CRD accepts', () => {
    expect(manifest).toBe(`apiVersion: khoster.mdlmr.fr/v1alpha1
kind: App
metadata:
  name: recettes
  namespace: tenant-paule
spec:
  type: react
  image: "ghcr.io/acme/khoster-apps/paule-recettes@${digest}"
  release: 3
  hostname: "recettes-paule.mdlmr.fr"
`);
    const value = (field: string) => JSON.parse(new RegExp(`${field}: (.+)`).exec(manifest)![1]!);
    expect(value('image')).toMatch(IMAGE);
    expect(value('hostname')).toMatch(HOSTNAME);
  });

  it('lives next to the tenant', () => {
    expect(appPath('paule', 'recettes')).toBe('tenants/paule/apps/recettes.yaml');
  });
});
