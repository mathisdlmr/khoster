import { type AuthResponse, authResponseSchema, errorResponseSchema } from '@khoster/contracts';

// The access token lives in memory only (never localStorage); the refresh token is an HttpOnly
// cookie this code never sees. Module-level state on purpose: React StrictMode runs effects twice,
// and a refresh promise kept in a component would fire two refreshes. The second one would present
// a token the first just rotated, and the server would revoke the whole session (ADR 0014).
let accessToken: string | null = null;
let refreshing: Promise<AuthResponse | null> | null = null;

export const getAccessToken = () => accessToken;

export function clearSession() {
  accessToken = null;
}

/** Same lock name in every tab: one refresh at a time per browser, the next tab reuses the new cookie. */
function withRefreshLock<T>(fn: () => Promise<T>): Promise<T> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  return locks ? locks.request('khoster-refresh', fn) : fn();
}

/**
 * Exchanges the refresh cookie for a new access token. Concurrent callers in this tab share one
 * request; other tabs wait for the lock. Resolves to null when there is no valid session.
 */
export function refreshSession(): Promise<AuthResponse | null> {
  refreshing ??= withRefreshLock(async () => {
    const res = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'same-origin' });
    if (!res.ok) {
      accessToken = null;
      return null;
    }
    const session = authResponseSchema.parse(await res.json());
    accessToken = session.accessToken;
    return session;
  }).finally(() => {
    refreshing = null;
  });
  return refreshing;
}

/** Stores the session returned by login or registration. */
export function startSession(session: AuthResponse) {
  accessToken = session.accessToken;
}

/**
 * fetch for /api routes: adds the access token and, on a 401, refreshes once and replays.
 * Auth routes are sent as is (a 401 there is an answer, not an expired token).
 */
export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const send = () => {
    const headers = new Headers(init.headers);
    if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
    return fetch(path, { ...init, headers, credentials: 'same-origin' });
  };
  const res = await send();
  if (res.status !== 401 || path.startsWith('/api/auth/')) return res;
  return (await refreshSession()) ? send() : res;
}

/** API failure, parsed from `{ error: { code, message, details? } }`. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

/** apiFetch + JSON body + ApiError on failure. Returns undefined for 204. */
export async function apiJson<T>(
  path: string,
  init: RequestInit & { json?: unknown } = {},
): Promise<T> {
  const { json, ...rest } = init;
  const res = await apiFetch(path, {
    ...rest,
    ...(json !== undefined && {
      body: JSON.stringify(json),
      headers: { 'content-type': 'application/json', ...rest.headers },
    }),
  });
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = errorResponseSchema.safeParse(body);
    const { code, message, details } = error.success
      ? error.data.error
      : { code: 'HTTP_ERROR', message: res.statusText, details: undefined };
    throw new ApiError(res.status, code, message, details);
  }
  return body as T;
}
