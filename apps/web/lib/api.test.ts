import type { AuthResponse } from '@khoster/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const session = (token: string): AuthResponse => ({
  accessToken: token,
  user: {
    id: '01a28041-1b9a-7fe7-9bcb-e7fb0fbb8f4e',
    email: 'a@b.fr',
    displayName: 'A',
    slug: 'alice',
    role: 'USER',
  },
});
const json = (status: number, body: unknown = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

// Fresh module per test: its state (token, in-flight refresh) is module-level by design.
let api: typeof import('./api');
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(async () => {
  vi.resetModules();
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  api = await import('./api');
});

afterEach(() => vi.unstubAllGlobals());

const authHeader = (call: number) =>
  new Headers(fetchMock.mock.calls[call]![1]?.headers).get('Authorization');

describe('apiFetch', () => {
  it('sends the access token', async () => {
    api.startSession(session('t1'));
    fetchMock.mockResolvedValueOnce(json(200));
    await api.apiFetch('/api/users');
    expect(authHeader(0)).toBe('Bearer t1');
  });

  it('refreshes once after a 401 and replays with the new token', async () => {
    api.startSession(session('old'));
    fetchMock
      .mockResolvedValueOnce(json(401))
      .mockResolvedValueOnce(json(200, session('new')))
      .mockResolvedValueOnce(json(200, { ok: true }));

    const res = await api.apiFetch('/api/users');
    expect(res.status).toBe(200);
    expect(fetchMock.mock.calls[1]![0]).toBe('/api/auth/refresh');
    expect(authHeader(2)).toBe('Bearer new');
  });

  it('runs a single refresh when several requests fail together', async () => {
    api.startSession(session('old'));
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/api/auth/refresh') return json(200, session('new'));
      return new Headers(init?.headers).get('Authorization') === 'Bearer new'
        ? json(200)
        : json(401);
    });

    const results = await Promise.all([
      api.apiFetch('/api/a'),
      api.apiFetch('/api/b'),
      api.apiFetch('/api/c'),
    ]);
    expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(fetchMock.mock.calls.filter(([url]) => url === '/api/auth/refresh')).toHaveLength(1);
  });

  it('returns the 401 and forgets the token when the session is gone', async () => {
    api.startSession(session('old'));
    fetchMock.mockResolvedValueOnce(json(401)).mockResolvedValueOnce(json(401));
    expect((await api.apiFetch('/api/users')).status).toBe(401);
    expect(api.getAccessToken()).toBeNull();
  });

  it('never refreshes for auth routes', async () => {
    fetchMock.mockResolvedValueOnce(json(401));
    await api.apiFetch('/api/auth/login', { method: 'POST' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('refreshSession', () => {
  it('takes the cross-tab lock', async () => {
    const request = vi.fn((_name: string, fn: () => Promise<unknown>) => fn());
    vi.stubGlobal('navigator', { locks: { request } });
    fetchMock.mockResolvedValueOnce(json(200, session('t')));

    await api.refreshSession();
    expect(request).toHaveBeenCalledWith('khoster-refresh', expect.any(Function));
    expect(api.getAccessToken()).toBe('t');
  });

  it('allows a new refresh once the previous one settled', async () => {
    fetchMock.mockImplementation(async () => json(200, session('t')));
    await api.refreshSession();
    await api.refreshSession();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
