import type { App } from '@khoster/contracts';
import Link from 'next/link';
import { AppTile } from '@/components/app-tile';
import { ReleaseChip } from '@/components/release-chip';
import { ago } from '@/lib/format';

/** An app on a grid of cards: the whole card links to the app page. */
export function AppCard({ app }: { app: App }) {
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
