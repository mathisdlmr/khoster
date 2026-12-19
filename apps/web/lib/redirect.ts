/**
 * Where to go after login. Only same-origin paths: `?next=https://evil.example`, `//evil.example`
 * or `/\t/evil.example` (the URL parser drops tabs and newlines) would make the login page an open
 * redirect. Resolve like the browser does, then compare origins, rather than matching prefixes.
 */
export function safeNext(raw: string | null | undefined, origin = window.location.origin): string {
  if (!raw) return '/';
  const url = new URL(raw, origin);
  return url.origin === origin ? url.pathname + url.search + url.hash : '/';
}
