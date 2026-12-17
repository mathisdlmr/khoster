import type { CookieOptions, Request, Response } from 'express';

// __Host- binds the cookie to khoster.mdlmr.fr: tenant sites on *.mdlmr.fr cannot overwrite it.
// The prefix requires Path=/ (ADR 0014).
export const REFRESH_COOKIE = '__Host-khoster_rt';
export const REFRESH_TTL_MS = 7 * 24 * 3600 * 1000;

const options: CookieOptions = { httpOnly: true, secure: true, sameSite: 'strict', path: '/' };

export const setRefreshCookie = (res: Response, token: string) =>
  res.cookie(REFRESH_COOKIE, token, { ...options, maxAge: REFRESH_TTL_MS });

export const clearRefreshCookie = (res: Response) => res.clearCookie(REFRESH_COOKIE, options);

export function readRefreshCookie(req: Request): string | undefined {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [name, ...value] = part.trim().split('=');
    if (name === REFRESH_COOKIE) return value.join('=') || undefined;
  }
  return undefined;
}
