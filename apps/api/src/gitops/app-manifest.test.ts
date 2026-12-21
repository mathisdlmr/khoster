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

  it('writes the runtime variables sorted by name, values kept inside their YAML string', () => {
    const withEnv = appManifest({
      tenant: 'paule',
      app: 'blog',
      type: 'NEXTJS',
      imageRef: 'ghcr.io/acme/khoster-apps/paule-blog',
      imageDigest: digest,
      release: 1,
      hostname: 'blog-paule.mdlmr.fr',
      env: { SITE_NAME: 'Mon "blog"\nspec: {}', API_URL: 'https://api.example' },
    });
    expect(
      withEnv.endsWith(`  hostname: "blog-paule.mdlmr.fr"
  env:
    - name: API_URL
      value: "https://api.example"
    - name: SITE_NAME
      value: "Mon \\"blog\\"\\nspec: {}"
`),
    ).toBe(true);
    expect(withEnv.match(/^spec:/gm)).toHaveLength(1);
  });

  it('asks for the secrets of the app before its variables', () => {
    const withSecrets = appManifest({
      tenant: 'paule',
      app: 'blog',
      type: 'NEXTJS',
      imageRef: 'ghcr.io/acme/khoster-apps/paule-blog',
      imageDigest: digest,
      release: 1,
      hostname: 'blog-paule.mdlmr.fr',
      env: { API_URL: 'https://api.example' },
      secretsRef: true,
    });
    expect(withSecrets).toContain(`  hostname: "blog-paule.mdlmr.fr"
  secretsRef: true
  env:
`);
  });

  it('lives next to the tenant', () => {
    expect(appPath('paule', 'recettes')).toBe('tenants/paule/apps/recettes.yaml');
  });
});
