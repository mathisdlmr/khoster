'use client';

import type { SessionUser } from '@khoster/contracts';
import { type QueryClient, useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { apiFetch, apiJson, clearSession, getAccessToken, refreshSession } from './api';

export const SESSION_KEY = ['session'] as const;

/** Current user, or null when signed out. Page load: the refresh cookie restores the session. */
async function loadSession(): Promise<SessionUser | null> {
  if (!getAccessToken()) return (await refreshSession())?.user ?? null;
  return apiJson<SessionUser>('/api/auth/me').catch(() => null);
}

export function useSession() {
  return useQuery({ queryKey: SESSION_KEY, queryFn: loadSession, staleTime: Infinity });
}

/** After login or registration: the session is known, no need to refetch it. */
export function setSessionUser(queryClient: QueryClient, user: SessionUser | null) {
  queryClient.setQueryData(SESSION_KEY, user);
}

export function useLogout(queryClient: QueryClient) {
  const router = useRouter();
  return async () => {
    await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
    clearSession();
    queryClient.clear();
    router.replace('/login');
  };
}
