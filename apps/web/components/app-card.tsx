import type { App } from '@khoster/contracts';
import Link from 'next/link';
import { AppTile, typeLabels } from '@/components/app-tile';
import { ReleaseChip } from '@/components/release-chip';
import { ago } from '@/lib/format';

/** An app in the feed or on a grid: the whole card links to the app page. */
export function AppCard({ app }: { app: App }) {
  const release = app.latestRelease;
  return (
    <article className="@container panel relative px-[18px] pt-4 pb-3 transition-shadow duration-150 hover:shadow-[0_2px_8px_rgb(20_35_50/0.2)]">
      <div className="grid grid-cols-[48px_1fr] items-center gap-x-3.5 gap-y-2.5 @md:grid-cols-[48px_1fr_auto]">
        <AppTile id={app.id} type={app.type} />
        <div className="grid min-w-0">
          <h3 className="text-lg leading-tight font-bold">
            {/* The whole card is the link (::after), the URL stays a separate link above it. */}
            <Link
              href={`/apps/${app.id}`}
              className="font-bold text-foreground after:absolute after:inset-0 after:rounded-xl hover:no-underline"
            >
              {app.name}
            </Link>
          </h3>
          <a
            href={app.url}
            target="_blank"
            rel="noreferrer"
            className="relative z-[1] w-fit text-sm font-normal text-muted-foreground [overflow-wrap:anywhere]"
          >
            {app.hostname}
          </a>
        </div>
        {release && (
          <div className="col-span-2 @md:col-span-1">
            <ReleaseChip status={release.status} />
          </div>
        )}
      </div>
      <div className="mt-3.5 flex justify-between gap-3 border-t pt-2.5 text-sm font-medium text-muted-foreground">
        <span>{typeLabels[app.type]}</span>
        {release ? (
          <>
            <span>v{release.number}</span>
            <span>{ago(release.updatedAt)}</span>
          </>
        ) : (
          <span>Pas encore de zip</span>
        )}
      </div>
    </article>
  );
}
