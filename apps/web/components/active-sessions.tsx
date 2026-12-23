'use client';

import type { ActiveSession } from '@khoster/contracts';
import { CheckCircleIcon, DesktopIcon } from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Chip } from '@/components/chip';
import { Button } from '@/components/ui/button';
import { apiJson, clearSession } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { ago } from '@/lib/format';

/** « Firefox sur Linux » is enough: the raw user agent is long and unreadable. */
export function deviceName(userAgent: string | null): string {
  if (!userAgent) return 'Appareil inconnu';
  const browser =
    ['Edg', 'Firefox', 'Chrome', 'Safari'].find((b) => userAgent.includes(`${b}/`)) ?? 'Navigateur';
  const system =
    ['Android', 'iPhone', 'iPad', 'Windows', 'Mac OS', 'Linux'].find((s) =>
      userAgent.includes(s),
    ) ?? 'système inconnu';
  return `${browser === 'Edg' ? 'Edge' : browser} sur ${system === 'Mac OS' ? 'macOS' : system}`;
}

export function ActiveSessions() {
  const queryClient = useQueryClient();
  const router = useRouter();
  const sessions = useQuery({
    queryKey: ['sessions'],
    queryFn: () => apiJson<ActiveSession[]>('/api/auth/sessions'),
  });
  const revoke = useMutation({
    mutationFn: (id: string) => apiJson<void>(`/api/auth/sessions/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Appareil déconnecté');
      void queryClient.invalidateQueries({ queryKey: ['sessions'] });
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  const revokeAll = useMutation({
    mutationFn: () => apiJson<void>('/api/auth/logout-all', { method: 'POST' }),
    onSuccess: () => {
      clearSession();
      queryClient.clear();
      router.replace('/login');
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  if (sessions.isError) return <p className="text-err">{errorMessage(sessions.error)}</p>;
  if (!sessions.data) return null;
  return (
    <div className="grid gap-3">
      <ul className="divide-y">
        {sessions.data.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center gap-3 py-2.5">
            <DesktopIcon weight="bold" aria-hidden className="text-muted-foreground" />
            <div className="grid min-w-48 flex-1">
              <span className="font-semibold">{deviceName(s.userAgent)}</span>
              <span className="text-sm text-muted-foreground">
                connecté {ago(s.signedInAt)}, actif {ago(s.lastActiveAt)}
              </span>
            </div>
            {s.current ? (
              <Chip tone="ok" icon={CheckCircleIcon}>
                Cet appareil
              </Chip>
            ) : (
              <Button
                size="sm"
                variant="secondary"
                disabled={revoke.isPending}
                aria-label={`Déconnecter ${deviceName(s.userAgent)}`}
                onClick={() => revoke.mutate(s.id)}
              >
                Déconnecter
              </Button>
            )}
          </li>
        ))}
      </ul>
      <Button
        variant="destructive"
        size="sm"
        className="h-auto min-h-9 w-fit max-w-full py-1.5 whitespace-normal"
        disabled={revokeAll.isPending}
        onClick={() => revokeAll.mutate()}
      >
        Déconnecter tous les appareils, celui-ci compris
      </Button>
    </div>
  );
}
