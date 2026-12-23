'use client';

import { APP_SIZE, type QuotaUsage } from '@khoster/contracts';
import { cpu } from '@/components/app-activity';

const decimal = (n: number) => n.toLocaleString('fr-FR', { maximumFractionDigits: 1 });
const mebibytes = (mi: number) => `${decimal(mi)} Mo`;
const percent = (part: number, whole: number) => Math.round((part / whole) * 100);

/** A labelled meter: the numbers are written out, the bar only repeats them. */
function Meter({
  label,
  value,
  max,
  text,
}: {
  label: string;
  value: number;
  max: number;
  text: string;
}) {
  const pct = Math.min(100, percent(value, max));
  return (
    <div className="grid gap-1">
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="font-semibold">{label}</span>
        <span className="tabular-nums text-muted-foreground">{text}</span>
      </div>
      <div
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={text}
        className="h-2 overflow-hidden rounded-full bg-muted"
      >
        <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/**
 * The quota of an account and what it uses: reserved resources now (ResourceQuota), and the
 * average use of each app over 24 hours against what the app reserves (APP_SIZE).
 */
export function QuotaUsagePanel({ usage }: { usage: QuotaUsage }) {
  const { quota, used } = usage;
  return (
    <div className="@container grid gap-4">
      <div className="grid gap-3.5 @xl:grid-cols-2">
        <Meter
          label="Apps"
          value={usage.apps}
          max={quota.maxApps}
          text={`${usage.apps} / ${quota.maxApps}`}
        />
        {used && (
          <>
            <Meter
              label="CPU réservé"
              value={used.requestsCpuMillis}
              max={quota.requestsCpuMillis}
              text={`${decimal(used.requestsCpuMillis)} / ${quota.requestsCpuMillis} mCPU`}
            />
            <Meter
              label="Mémoire réservée"
              value={used.requestsMemoryMi}
              max={quota.requestsMemoryMi}
              text={`${mebibytes(used.requestsMemoryMi)} / ${mebibytes(quota.requestsMemoryMi)}`}
            />
            <Meter
              label="Mémoire maximale"
              value={used.limitsMemoryMi}
              max={quota.limitsMemoryMi}
              text={`${mebibytes(used.limitsMemoryMi)} / ${mebibytes(quota.limitsMemoryMi)}`}
            />
          </>
        )}
      </div>
      {!used && (
        <p className="text-sm text-muted-foreground">
          La consommation n&apos;est pas disponible pour l&apos;instant.
        </p>
      )}
      {usage.usage && usage.usage.length > 0 && (
        <div className="grid gap-2">
          <h3 className="text-sm font-semibold">Utilisation moyenne sur 24 h, par app</h3>
          <p className="text-sm text-muted-foreground">
            Chaque app réserve {APP_SIZE.cpuMillis} mCPU et {APP_SIZE.memoryMi} Mo : le pourcentage
            dit quelle part elle en utilise.
          </p>
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground">
              <tr>
                <th className="py-1 font-semibold">App</th>
                <th className="py-1 text-right font-semibold">CPU</th>
                <th className="py-1 text-right font-semibold">Mémoire</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {usage.usage.map((app) => (
                <tr key={app.id}>
                  <td className="py-2">{app.name}</td>
                  <td className="py-2 pl-3 text-right tabular-nums">
                    {app.cpuMillis === null
                      ? '—'
                      : `${cpu(app.cpuMillis / 1000)} (${percent(app.cpuMillis, APP_SIZE.cpuMillis)} %)`}
                  </td>
                  <td className="py-2 pl-3 text-right tabular-nums">
                    {app.memoryMi === null
                      ? '—'
                      : `${mebibytes(app.memoryMi)} (${percent(app.memoryMi, APP_SIZE.memoryMi)} %)`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
