'use client';

import type { App, Release, ReleaseDetails } from '@khoster/contracts';
import {
  ArrowCounterClockwiseIcon,
  ArrowLeftIcon,
  GitPullRequestIcon,
  PlayCircleIcon,
} from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { AppActivityPanel } from '@/components/app-activity';
import { AppLogs } from '@/components/app-logs';
import { AppSecrets } from '@/components/app-secrets';
import { AppTile, typeLabels } from '@/components/app-tile';
import { AppVariables } from '@/components/app-variables';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { DropZone } from '@/components/drop-zone';
import { Field } from '@/components/field';
import { ReleaseChip } from '@/components/release-chip';
import { Timeline } from '@/components/timeline';
import { Button } from '@/components/ui/button';
import { apiJson } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { ago } from '@/lib/format';
import { CANCELLABLE, isMoving } from '@/lib/releases';

/** Every 5 s while the platform works on the release (spec: TanStack Query polling). */
const poll = (status: Release['status'] | undefined) => (status && isMoving(status) ? 5000 : false);

function Box({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <section className="grid grid-cols-1 content-start gap-3 panel p-[18px]">
      {title && <h2>{title}</h2>}
      {children}
    </section>
  );
}

function CurrentRelease({ appId, releaseId }: { appId: string; releaseId: string }) {
  const queryClient = useQueryClient();
  const release = useQuery({
    queryKey: ['releases', releaseId],
    queryFn: () => apiJson<ReleaseDetails>(`/api/releases/${releaseId}`),
    refetchInterval: (query) => poll(query.state.data?.status),
  });
  const cancel = useMutation({
    mutationFn: () => apiJson<Release>(`/api/releases/${releaseId}/cancel`, { method: 'POST' }),
    onSuccess: () => {
      toast.success('Release annulée');
      void queryClient.invalidateQueries({ queryKey: ['releases', releaseId] });
      void queryClient.invalidateQueries({ queryKey: ['apps', appId] });
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  // The verdict reaches this query first: refresh the app now, its chip would wait for its own poll.
  const status = release.data?.status;
  useEffect(() => {
    if (status && !isMoving(status))
      void queryClient.invalidateQueries({ queryKey: ['apps', appId] });
  }, [status, appId, queryClient]);

  if (release.isError) return <p className="text-err">{errorMessage(release.error)}</p>;
  const r = release.data;
  if (!r) return null;
  const removed = r.removedFiles.filter((f) => f.path !== 'khoster.json');
  return (
    <Box title={`Release v${r.number}`}>
      <Timeline release={r} />
      {removed.length > 0 && (
        <p className="text-sm text-muted-foreground">
          Retirés du zip :{' '}
          <span className="font-mono">{removed.map((f) => f.path).join(', ')}</span>
          {removed.some((f) => f.path.split('/').at(-1)!.startsWith('.env')) &&
            '. Les fichiers .env ne sont jamais publiés : déclare ces valeurs dans les variables de l’app.'}
        </p>
      )}
      {(r.prUrl || r.buildRunUrl) && (
        <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-sm">
          {r.prUrl && (
            <a href={r.prUrl} target="_blank" rel="noreferrer" className="flex items-center gap-1">
              <GitPullRequestIcon weight="bold" aria-hidden /> Voir la PR
            </a>
          )}
          {r.buildRunUrl && (
            <a
              href={r.buildRunUrl}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1"
            >
              <PlayCircleIcon weight="bold" aria-hidden /> Voir le run CI
            </a>
          )}
        </div>
      )}
      {CANCELLABLE.includes(r.status) && (
        <Button
          variant="destructive"
          size="sm"
          className="w-fit"
          disabled={cancel.isPending}
          onClick={() => cancel.mutate()}
        >
          Annuler cette release
        </Button>
      )}
    </Box>
  );
}

function History({ appId }: { appId: string }) {
  const queryClient = useQueryClient();
  const releases = useQuery({
    queryKey: ['apps', appId, 'releases'],
    queryFn: () => apiJson<Release[]>(`/api/apps/${appId}/releases`),
    refetchInterval: (query) => poll(query.state.data?.find((r) => isMoving(r.status))?.status),
  });
  const [target, setTarget] = useState<Release>();
  const rollback = useMutation({
    mutationFn: (release: Release) =>
      apiJson<Release>(`/api/releases/${release.id}/rollback`, { method: 'POST' }),
    onSuccess: (release) => {
      setTarget(undefined);
      toast.success(`Release v${release.number} en route : retour à une version précédente`);
      void queryClient.invalidateQueries({ queryKey: ['apps'] });
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  if (!releases.data || releases.data.length < 2) return null;
  const numbers = new Map(releases.data.map((r) => [r.id, r.number]));
  return (
    <Box title="Historique">
      <ul className="divide-y">
        {releases.data.map((release) => (
          <li key={release.id} className="flex flex-wrap items-center gap-3 py-2">
            <span className="font-semibold">v{release.number}</span>
            <ReleaseChip status={release.status} />
            {release.rollbackOf && numbers.has(release.rollbackOf) && (
              <span className="text-sm text-muted-foreground">
                retour à v{numbers.get(release.rollbackOf)}
              </span>
            )}
            <span className="flex-1" />
            {release.status === 'SUPERSEDED' && (
              <Button
                size="sm"
                variant="secondary"
                disabled={rollback.isPending}
                onClick={() => setTarget(release)}
                aria-label={`Revenir à cette version (v${release.number})`}
              >
                <ArrowCounterClockwiseIcon weight="bold" aria-hidden /> Revenir à cette version
              </Button>
            )}
            <span className="text-sm text-muted-foreground">{ago(release.createdAt)}</span>
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={target !== undefined}
        title={`Revenir à la v${target?.number ?? ''} ?`}
        confirmLabel="Revenir à cette version"
        busy={rollback.isPending}
        onConfirm={() => target && rollback.mutate(target)}
        onClose={() => setTarget(undefined)}
      >
        Le site repasse sur l&apos;image déjà construite de la v{target?.number}, sans nouvelle
        relecture. La version en ligne reste dans l&apos;historique : tu pourras y revenir.
      </ConfirmDialog>
    </Box>
  );
}

/** Typing the name is the confirmation: the site goes offline and its history with it. */
function DeleteApp({ app }: { app: App }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [typed, setTyped] = useState('');
  const remove = useMutation({
    mutationFn: () => apiJson<void>(`/api/apps/${app.id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success(`${app.name} est supprimée, le site sera hors ligne dans quelques minutes`);
      void queryClient.invalidateQueries({ queryKey: ['apps'] });
      router.push('/');
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  return (
    <Box title="Supprimer l’app">
      <p className="text-sm text-muted-foreground">
        Le site {app.hostname} est retiré et son historique avec. Pour confirmer, tape le nom de
        l’app.
      </p>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          remove.mutate();
        }}
      >
        <div className="min-w-48 flex-1">
          <Field
            id="delete-app-name"
            label={`Nom de l’app (${app.name})`}
            value={typed}
            autoComplete="off"
            onChange={(event) => setTyped(event.target.value)}
          />
        </div>
        <Button
          type="submit"
          variant="destructive"
          disabled={typed !== app.name || remove.isPending}
        >
          Supprimer
        </Button>
      </form>
    </Box>
  );
}

export default function AppPage() {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const app = useQuery({
    queryKey: ['apps', id],
    queryFn: () => apiJson<App>(`/api/apps/${id}`),
    refetchInterval: (query) => poll(query.state.data?.latestRelease?.status),
  });
  const upload = useMutation({
    mutationFn: (file: File) => {
      const body = new FormData();
      body.append('file', file);
      return apiJson<Release>(`/api/apps/${id}/releases`, { method: 'POST', body });
    },
    onSuccess: (release) => {
      toast.success(`Zip reçu : release v${release.number} en route`);
      void queryClient.invalidateQueries({ queryKey: ['apps'] });
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  if (app.isError) return <p className="text-err">{errorMessage(app.error)}</p>;
  const a = app.data;
  if (!a) return null;
  return (
    <section className="grid grid-cols-1 gap-4">
      <Link href="/" className="flex w-fit items-center gap-1.5 text-sm text-muted-foreground">
        <ArrowLeftIcon weight="bold" aria-hidden /> Mes apps
      </Link>
      <div className="panel flex flex-wrap items-center gap-x-4 gap-y-3 p-5">
        <AppTile id={a.id} type={a.type} className="size-[72px]" />
        <div className="grid">
          <h1>{a.name}</h1>
          <a href={a.url} target="_blank" rel="noreferrer" className="w-fit text-sm">
            {a.hostname}
          </a>
        </div>
        <span className="flex-1" />
        <span className="text-sm text-muted-foreground">{typeLabels[a.type]}</span>
        {a.latestRelease && <ReleaseChip status={a.latestRelease.status} />}
      </div>
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[290px_minmax(0,1fr)] xl:grid-cols-[290px_minmax(0,1fr)_330px]">
        {a.latestRelease ? (
          <CurrentRelease appId={a.id} releaseId={a.latestRelease.id} />
        ) : (
          <Box title="Pas encore de release">
            <p className="text-muted-foreground">
              Dépose le zip de ton site : on vérifie l&apos;archive, on construit l&apos;image, puis
              l&apos;admin relit avant la mise en ligne.
            </p>
          </Box>
        )}
        <div className="grid grid-cols-1 gap-4">
          <DropZone
            key={upload.data?.id} // a sent zip clears the zone
            busy={upload.isPending}
            sendLabel={a.currentReleaseId ? 'Mettre à jour' : 'Mettre en ligne'}
            onSend={(file) => upload.mutate(file)}
          />
          {a.currentReleaseId && <AppActivityPanel appId={a.id} />}
          {a.currentReleaseId && <AppLogs appId={a.id} />}
        </div>
        <div className="grid grid-cols-1 items-start gap-4 md:max-xl:grid-cols-2 lg:max-xl:col-span-2">
          <History appId={a.id} />
          {a.type === 'NEXTJS' && <AppVariables app={a} />}
          {a.type === 'NEXTJS' && <AppSecrets app={a} />}
          <DeleteApp app={a} />
        </div>
      </div>
    </section>
  );
}
