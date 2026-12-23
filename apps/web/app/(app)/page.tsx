'use client';

import type { App, QuotaUsage } from '@khoster/contracts';
import {
  CheckCircleIcon,
  CubeIcon,
  HammerIcon,
  HourglassMediumIcon,
  PlusCircleIcon,
  XCircleIcon,
} from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { AppCard } from '@/components/app-card';
import { QuotaUsagePanel } from '@/components/quota-usage';
import { Chip } from '@/components/chip';
import { buttonVariants } from '@/components/ui/button';
import { apiJson } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { isMoving, statusMeta } from '@/lib/releases';
import { useSession } from '@/lib/session';

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

/** Recap chips under the greeting (07-design-system.md, "Résumé d'accueil"). */
function Summary({ apps }: { apps: App[] }) {
  const statuses = apps.flatMap((app) => (app.latestRelease ? [app.latestRelease.status] : []));
  const live = statuses.filter((s) => s === 'LIVE').length;
  const moving = statuses.filter(isMoving).length;
  const waiting = statuses.filter((s) => s === 'AWAITING_APPROVAL').length;
  const failed = statuses.filter((s) => statusMeta[s].tone === 'err').length;
  if (apps.length === 0) {
    return (
      <Chip tone="muted" icon={CubeIcon}>
        Aucune app pour l&apos;instant
      </Chip>
    );
  }
  return (
    <>
      {live > 0 && (
        <Chip tone="ok" icon={CheckCircleIcon}>
          {plural(live, 'app en ligne', 'apps en ligne')}
        </Chip>
      )}
      {moving > 0 && (
        <Chip tone="info" icon={HammerIcon}>
          {plural(moving, 'build en cours', 'builds en cours')}
        </Chip>
      )}
      {waiting > 0 && (
        <Chip tone="warn" icon={HourglassMediumIcon}>
          {plural(waiting, 'app en attente de relecture', 'apps en attente de relecture')}
        </Chip>
      )}
      {failed > 0 && (
        <Chip tone="err" icon={XCircleIcon}>
          {plural(failed, 'app en échec à corriger', 'app en échecs à corriger')}
        </Chip>
      )}
    </>
  );
}

export default function HomePage() {
  const { data: user } = useSession();
  const quota = useQuery({
    queryKey: ['quota'],
    queryFn: () => apiJson<QuotaUsage>('/api/quota'),
  });
  const apps = useQuery({
    queryKey: ['apps'],
    queryFn: () => apiJson<App[]>('/api/apps'),
    // A build or a deployment under way: follow it.
    refetchInterval: (query) =>
      query.state.data?.some((app) => app.latestRelease && isMoving(app.latestRelease.status))
        ? 5000
        : false,
  });

  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[250px_minmax(0,1fr)_320px]">
      <section className="lg:max-xl:col-span-2">
        <h1>Salut {user?.displayName}.</h1>
        <div className="mt-4 flex flex-wrap gap-2 xl:flex-col xl:items-start">
          {apps.data && <Summary apps={apps.data} />}
        </div>
      </section>
      <section>
        <div className="mb-4 flex items-center gap-3">
          <h2>Mes apps</h2>
          <span className="flex-1" />
          <Link href="/apps/new" className={buttonVariants({ className: 'hover:no-underline' })}>
            <PlusCircleIcon weight="bold" aria-hidden />
            Nouvelle app
          </Link>
        </div>
        {apps.isError && <p className="text-err">{errorMessage(apps.error)}</p>}
        {apps.data?.length === 0 && (
          <p className="text-muted-foreground">
            Crée ta première app : un nom, un type, et tu pourras y déposer ton site.
          </p>
        )}
        <div className="grid gap-4">
          {apps.data?.map((app) => (
            <AppCard key={app.id} app={app} />
          ))}
        </div>
      </section>
      <section className="panel p-[18px]">
        <h2 className="mb-3.5">Mes quotas</h2>
        {quota.isError && <p className="text-err">{errorMessage(quota.error)}</p>}
        {quota.data && <QuotaUsagePanel usage={quota.data} />}
      </section>
    </div>
  );
}
