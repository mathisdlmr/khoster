/**
 * Where to go after login. Only same-site paths: `?next=https://evil.example` or `//evil.example`
 * would turn the login page into an open redirect.
 */
export function safeNext(raw: string | null | undefined): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\')) return '/';
  return raw;
}
