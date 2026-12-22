'use client';

import { LOG_WINDOWS, type LogLine } from '@khoster/contracts';
import { ArrowClockwiseIcon } from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { apiJson } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { clock } from '@/lib/format';

const windowLabels: Record<(typeof LOG_WINDOWS)[number], string> = {
  '15m': '15 min',
  '1h': '1 h',
  '6h': '6 h',
  '24h': '24 h',
};

/** The site's last lines, newest first. Refreshed on demand: no streaming. */
export function AppLogs({ appId }: { appId: string }) {
  const [since, setSince] = useState<(typeof LOG_WINDOWS)[number]>('1h');
  const [hideProbes, setHideProbes] = useState(true);
  const probes = hideProbes ? 'hide' : 'show';
  const logs = useQuery({
    queryKey: ['apps', appId, 'logs', since, probes],
    queryFn: () => apiJson<LogLine[]>(`/api/apps/${appId}/logs?since=${since}&probes=${probes}`),
    retry: false,
  });
  return (
    <section className="grid content-start gap-3 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex-1">Logs</h2>
        <label className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
          <input
            type="checkbox"
            checked={hideProbes}
            onChange={(event) => setHideProbes(event.target.checked)}
            className="accent-primary"
          />
          Masquer les sondes kube-probe
        </label>
        <label className="sr-only" htmlFor="logs-since">
          Période
        </label>
        <select
          id="logs-since"
          value={since}
          onChange={(event) => setSince(event.target.value as typeof since)}
          className="rounded-full border bg-background px-3 py-1 text-[13px]"
        >
          {LOG_WINDOWS.map((w) => (
            <option key={w} value={w}>
              {windowLabels[w]}
            </option>
          ))}
        </select>
        <Button
          size="icon"
          variant="secondary"
          aria-label="Rafraîchir les logs"
          disabled={logs.isFetching}
          onClick={() => void logs.refetch()}
        >
          <ArrowClockwiseIcon weight="fill" aria-hidden />
        </Button>
      </div>
      {logs.isError && <p className="text-err">{errorMessage(logs.error)}</p>}
      {logs.data?.length === 0 && (
        <p className="text-muted-foreground">Aucune ligne sur cette période.</p>
      )}
      {logs.data && logs.data.length > 0 && (
        <ol className="max-h-96 overflow-auto rounded-[10px] bg-muted p-3 font-mono text-[12px] leading-relaxed">
          {logs.data.map((l, i) => (
            <li key={i} className="[overflow-wrap:anywhere] whitespace-pre-wrap">
              <time dateTime={l.at} className="mr-2 text-muted-foreground">
                {clock(l.at)}
              </time>
              {l.line}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
