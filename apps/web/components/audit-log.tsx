'use client';

import { AUDIT_DOMAINS, type AuditPage } from '@khoster/contracts';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { apiJson } from '@/lib/api';
import { errorMessage } from '@/lib/errors';

const domainLabels: Record<(typeof AUDIT_DOMAINS)[number], string> = {
  auth: 'Connexions',
  user: 'Comptes',
  invitation: 'Invitations',
  app: 'Apps',
  release: 'Releases',
};

const when = new Intl.DateTimeFormat('fr-FR', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

/** The audit log for the admin: newest first, 50 lines at a time. */
export function AuditLog() {
  const [domain, setDomain] = useState<(typeof AUDIT_DOMAINS)[number] | ''>('');
  const log = useInfiniteQuery({
    queryKey: ['audit', domain],
    initialPageParam: '',
    queryFn: ({ pageParam }) => {
      const query = new URLSearchParams({
        ...(domain && { domain }),
        ...(pageParam && { cursor: pageParam }),
      });
      return apiJson<AuditPage>(`/api/audit?${query}`);
    },
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const entries = log.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <div className="grid gap-3">
      <div className="flex items-center gap-2">
        <label htmlFor="audit-domain" className="text-[13px] font-semibold">
          Actions
        </label>
        <select
          id="audit-domain"
          value={domain}
          onChange={(event) => setDomain(event.target.value as typeof domain)}
          className="rounded-full border bg-background px-3 py-1 text-[13px]"
        >
          <option value="">Toutes</option>
          {AUDIT_DOMAINS.map((d) => (
            <option key={d} value={d}>
              {domainLabels[d]}
            </option>
          ))}
        </select>
      </div>
      {log.isError && <p className="text-err">{errorMessage(log.error)}</p>}
      <ul className="divide-y rounded-xl border bg-card px-4">
        {entries.map((e) => (
          <li key={e.id} className="grid gap-0.5 py-2.5 sm:grid-cols-[10rem_1fr]">
            <time dateTime={e.createdAt} className="text-[12.5px] text-muted-foreground">
              {when.format(new Date(e.createdAt))}
            </time>
            <div className="grid gap-0.5">
              <span>
                <span className="font-mono text-[13px] font-semibold">{e.action}</span>{' '}
                <span className="text-muted-foreground">
                  par {e.actor ? e.actor.displayName : 'le système ou un compte supprimé'}
                </span>
              </span>
              {(Object.keys(e.metadata).length > 0 || e.ip) && (
                <span className="font-mono text-[12px] text-muted-foreground [overflow-wrap:anywhere]">
                  {Object.keys(e.metadata).length > 0 && JSON.stringify(e.metadata)}
                  {e.ip && ` · ${e.ip}`}
                </span>
              )}
            </div>
          </li>
        ))}
        {log.data && entries.length === 0 && (
          <li className="py-3 text-muted-foreground">Aucune action.</li>
        )}
      </ul>
      {log.hasNextPage && (
        <Button
          variant="secondary"
          size="sm"
          className="w-fit"
          disabled={log.isFetchingNextPage}
          onClick={() => void log.fetchNextPage()}
        >
          Plus ancien
        </Button>
      )}
    </div>
  );
}
