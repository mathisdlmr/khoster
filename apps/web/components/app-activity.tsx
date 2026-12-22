'use client';

import { ACTIVITY_WINDOWS, type AppActivity } from '@khoster/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { apiJson } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { megabytes } from '@/lib/format';

const windowLabels: Record<(typeof ACTIVITY_WINDOWS)[number], string> = {
  '1h': '1 h',
  '6h': '6 h',
  '24h': '24 h',
  '7d': '7 jours (moyenne par jour)',
};

const decimal = (n: number, digits = 1) =>
  n.toLocaleString('fr-FR', { maximumFractionDigits: digits });
const perHour = (rps: number) => `${decimal(rps * 3600)} /h`;
/** Millicores, or microcores under one: an idle site would always read « 0 m ». */
export const cpu = (cores: number) =>
  cores > 0 && cores < 0.001
    ? `${decimal(cores * 1e6, 0)} µCPU`
    : `${decimal(cores * 1000, 0)} mCPU`;
const at = new Intl.DateTimeFormat('fr-FR', {
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
});
const day = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });

const tiles: {
  key: keyof AppActivity;
  label: string;
  format: (v: number) => string;
  /** 5xx are a status: the error color, labelled, never a series color. */
  stroke: string;
}[] = [
  { key: 'requests', label: 'Requêtes', format: perHour, stroke: 'var(--primary)' },
  { key: 'errors', label: 'Erreurs 5xx', format: perHour, stroke: 'var(--err)' },
  { key: 'cpu', label: 'CPU', format: cpu, stroke: 'var(--primary)' },
  { key: 'memory', label: 'Mémoire', format: megabytes, stroke: 'var(--primary)' },
];

const W = 240;
const H = 48;

/** One series over the window: a 2px line on a recessive area, the hovered point named above. */
export function Sparkline({
  points,
  format,
  stroke,
  label,
  daily = false,
}: {
  points: [number, number][];
  format: (v: number) => string;
  stroke: string;
  label: string;
  /** One point per day: the hover names the day, not a time. */
  daily?: boolean;
}) {
  const [hover, setHover] = useState<number>();
  if (points.length < 2) {
    return <p className="h-12 text-[12.5px] text-muted-foreground">Pas encore de données.</p>;
  }
  const t0 = points[0]![0];
  const t1 = points.at(-1)![0];
  const max = Math.max(...points.map(([, v]) => v)) || 1;
  const x = (t: number) => ((t - t0) / (t1 - t0 || 1)) * W;
  const y = (v: number) => H - 2 - (v / max) * (H - 4);
  const line = points.map(([t, v]) => `${x(t).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const shown = hover === undefined ? undefined : points[hover];
  return (
    <div className="grid gap-1">
      <p className="h-4 text-[12px] text-muted-foreground" aria-live="polite">
        {shown
          ? `${(daily ? day : at).format(shown[0])} : ${format(shown[1])}`
          : `max ${format(max)}`}
      </p>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        className="h-12 w-full overflow-visible"
        role="img"
        aria-label={`${label} : maximum ${format(max)} sur la période`}
        onMouseMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          const t = t0 + ((event.clientX - box.left) / box.width) * (t1 - t0);
          let nearest = 0;
          points.forEach(([pt], i) => {
            if (Math.abs(pt - t) < Math.abs(points[nearest]![0] - t)) nearest = i;
          });
          setHover(nearest);
        }}
        onMouseLeave={() => setHover(undefined)}
      >
        <polygon points={`0,${H} ${line} ${W},${H}`} fill={stroke} opacity={0.08} />
        <polyline
          points={line}
          fill="none"
          stroke={stroke}
          strokeWidth={2}
          vectorEffect="non-scaling-stroke"
          strokeLinejoin="round"
        />
        {shown && (
          <line
            x1={x(shown[0])}
            x2={x(shown[0])}
            y1={0}
            y2={H}
            stroke="var(--muted-foreground)"
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>
    </div>
  );
}

/** Traffic and consumption of the site, read in Prometheus. No IPs, no visitors: aggregates only. */
export function AppActivityPanel({ appId }: { appId: string }) {
  const [since, setSince] = useState<(typeof ACTIVITY_WINDOWS)[number]>('24h');
  const activity = useQuery({
    queryKey: ['apps', appId, 'activity', since],
    queryFn: () => apiJson<AppActivity>(`/api/apps/${appId}/activity?since=${since}`),
    retry: false,
    refetchInterval: 60_000,
  });
  return (
    <section className="grid content-start gap-3 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex-1">Activité</h2>
        <label className="sr-only" htmlFor="activity-since">
          Période
        </label>
        <select
          id="activity-since"
          value={since}
          onChange={(event) => setSince(event.target.value as typeof since)}
          className="rounded-full border bg-background px-3 py-1 text-[13px]"
        >
          {ACTIVITY_WINDOWS.map((w) => (
            <option key={w} value={w}>
              {windowLabels[w]}
            </option>
          ))}
        </select>
      </div>
      {activity.isError && <p className="text-err">{errorMessage(activity.error)}</p>}
      {activity.data && (
        <div className="grid gap-4 sm:grid-cols-2">
          {tiles.map(({ key, label, format, stroke }) => {
            const points = activity.data[key];
            const last = points.at(-1)?.[1];
            return (
              <div key={key} className="grid gap-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[13px] font-semibold">{label}</span>
                  <span className="font-mono text-[15px] tabular-nums">
                    {last === undefined ? '—' : format(last)}
                  </span>
                </div>
                <Sparkline
                  points={points}
                  format={format}
                  stroke={stroke}
                  label={label}
                  daily={since === '7d'}
                />
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
