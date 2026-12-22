'use client';

import type { App } from '@khoster/contracts';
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
import { AppTile } from '@/components/app-tile';
import { Chip } from '@/components/chip';
import { ReleaseChip } from '@/components/release-chip';
import { buttonVariants } from '@/components/ui/button';
import { apiJson } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { ago } from '@/lib/format';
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

function AppCard({ app }: { app: App }) {
  const release = app.latestRelease;
  return (
    <article className="relative grid gap-2.5 rounded-xl border bg-card p-3.5 transition-colors duration-150 hover:border-foreground/20">
      <div className="flex items-start justify-between gap-2">
        <AppTile id={app.id} type={app.type} />
        {release && <ReleaseChip status={release.status} />}
      </div>
      <div className="grid">
        <h3 className="text-base font-semibold tracking-[-0.02em]">
          {/* The whole card is the link (::after), the URL stays a separate link above it. */}
          <Link
            href={`/apps/${app.id}`}
            className="text-foreground after:absolute after:inset-0 hover:no-underline"
          >
            {app.name}
          </Link>
        </h3>
        <a
          href={app.url}
          target="_blank"
          rel="noreferrer"
          className="relative z-[1] w-fit font-mono text-xs [overflow-wrap:anywhere]"
        >
          {app.hostname}
        </a>
      </div>
      <div className="flex flex-wrap gap-2 text-[12.5px] text-muted-foreground">
        {release ? (
          <>
            <span className="rounded-full bg-muted px-2.5 py-0.5 font-semibold text-foreground">
              v{release.number}
            </span>
            <span className="rounded-full bg-muted px-2.5 py-0.5">{ago(release.updatedAt)}</span>
          </>
        ) : (
          <span className="rounded-full bg-muted px-2.5 py-0.5">Pas encore de zip</span>
        )}
      </div>
    </article>
  );
}

export default function HomePage() {
  const { data: user } = useSession();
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
    <>
      <section>
        <h1>Salut {user?.displayName}.</h1>
        <div className="mt-3 flex flex-wrap gap-2">{apps.data && <Summary apps={apps.data} />}</div>
      </section>
      <section className="mt-9">
        <div className="mb-3 flex items-center gap-3">
          <h2>Mes apps</h2>
          <span className="flex-1" />
          <Link href="/apps/new" className={buttonVariants({ className: 'hover:no-underline' })}>
            <PlusCircleIcon weight="fill" aria-hidden />
            Nouvelle app
          </Link>
        </div>
        {apps.isError && <p className="text-err">{errorMessage(apps.error)}</p>}
        {apps.data?.length === 0 && (
          <p className="text-muted-foreground">
            Crée ta première app : un nom, un type, et tu pourras y déposer ton site.
          </p>
        )}
        <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3">
          {apps.data?.map((app) => (
            <AppCard key={app.id} app={app} />
          ))}
        </div>
      </section>
    </>
  );
}
