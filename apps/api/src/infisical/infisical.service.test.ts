import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Config } from '../config';
import { InfisicalService } from './infisical.service';

const config = {
  INFISICAL_URL: 'https://infisical.example',
  INFISICAL_CLIENT_ID: 'id',
  INFISICAL_CLIENT_SECRET: 'client-secret',
  INFISICAL_PROJECT_ID: 'project',
  INFISICAL_ENVIRONMENT: 'prod',
} as Config;

interface Call {
  method: string;
  url: string;
  body?: Record<string, unknown>;
}

/** Answers like Infisical: `folders` lists the folders per path, `status` overrides an answer. */
function fakeInfisical(folders: Record<string, string[]>, status: Record<string, number> = {}) {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const method = init.method ?? 'GET';
    const body = init.body
      ? (JSON.parse(init.body as string) as Record<string, unknown>)
      : undefined;
    calls.push({ method, url, body });
    const path = new URL(url).pathname;
    const code = status[`${method} ${path}`] ?? 200;
    const json = path.endsWith('/login')
      ? { accessToken: 'token', expiresIn: 3600 }
      : method === 'GET'
        ? {
            folders: (folders[new URL(url).searchParams.get('path')!] ?? []).map((name) => ({
              name,
            })),
          }
        : {};
    return new Response(JSON.stringify(json), { status: code });
  });
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

describe('InfisicalService', () => {
  it('is off until fully configured', () => {
    expect(new InfisicalService(config).enabled).toBe(true);
    expect(new InfisicalService({ ...config, INFISICAL_PROJECT_ID: undefined }).enabled).toBe(
      false,
    );
    expect(new InfisicalService({ ...config, INFISICAL_URL: undefined }).enabled).toBe(false);
  });

  it('creates the missing folders, then upserts the secret in the app folder', async () => {
    const calls = fakeInfisical({ '/': ['alice'], '/alice': [] });
    await new InfisicalService(config).putSecret('alice', 'blog', 'TOKEN', 'v4lue');
    expect(calls.map((c) => `${c.method} ${new URL(c.url).pathname}`)).toEqual([
      'POST /api/v1/auth/universal-auth/login',
      'GET /api/v2/folders',
      'GET /api/v2/folders',
      'POST /api/v2/folders',
      'PATCH /api/v4/secrets/batch',
    ]);
    expect(calls[3]!.body).toMatchObject({
      projectId: 'project',
      environment: 'prod',
      path: '/alice',
      name: 'blog',
    });
    expect(calls[4]!.body).toEqual({
      projectId: 'project',
      environment: 'prod',
      secretPath: '/alice/blog',
      mode: 'upsert',
      secrets: [{ secretKey: 'TOKEN', secretValue: 'v4lue' }],
    });
  });

  it('logs in once while the token is valid', async () => {
    const calls = fakeInfisical({});
    const infisical = new InfisicalService(config);
    await infisical.deleteSecret('alice', 'blog', 'A');
    await infisical.deleteSecret('alice', 'blog', 'B');
    expect(calls.filter((c) => c.url.endsWith('/login'))).toHaveLength(1);
  });

  it('treats a missing secret or folder as deleted', async () => {
    fakeInfisical({}, { 'DELETE /api/v4/secrets/A': 404, 'DELETE /api/v2/folders/blog': 404 });
    const infisical = new InfisicalService(config);
    await expect(infisical.deleteSecret('alice', 'blog', 'A')).resolves.toBeUndefined();
    await expect(infisical.deleteApp('alice', 'blog')).resolves.toBeUndefined();
  });

  it('fails with the status only, never the value', async () => {
    fakeInfisical({ '/': ['alice'], '/alice': ['blog'] }, { 'PATCH /api/v4/secrets/batch': 403 });
    const error = await new InfisicalService(config)
      .putSecret('alice', 'blog', 'TOKEN', 'v4lue')
      .catch((err: Error) => err);
    expect(String(error)).toBe('Error: Infisical put secret failed (HTTP 403)');
  });
});
