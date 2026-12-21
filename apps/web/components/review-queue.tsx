'use client';

import { type PendingRelease, type Release, rejectReleaseSchema } from '@khoster/contracts';
import {
  CheckCircleIcon,
  GitPullRequestIcon,
  PlayCircleIcon,
  XCircleIcon,
} from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { toast } from 'sonner';
import { AppTile, typeLabels } from '@/components/app-tile';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { apiJson } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { ago, megabytes } from '@/lib/format';

function Env({ title, env }: { title: string; env: Record<string, string> }) {
  const entries = Object.entries(env);
  if (entries.length === 0) return null;
  return (
    <div className="grid gap-1">
      <h4 className="text-[13px] font-semibold">{title}</h4>
      <ul className="font-mono text-[12px] [overflow-wrap:anywhere]">
        {entries.map(([key, value]) => (
          <li key={key}>
            {key}=<span className="text-muted-foreground">{value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function RejectForm({ busy, onReject }: { busy: boolean; onReject: (comment: string) => void }) {
  const [comment, setComment] = useState('');
  const [error, setError] = useState<string>();
  const id = useId();
  return (
    <form
      noValidate
      className="grid gap-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        const parsed = rejectReleaseSchema.safeParse({ comment });
        if (!parsed.success) return setError(parsed.error.issues[0]?.message);
        setError(undefined);
        onReject(parsed.data.comment);
      }}
    >
      <Label htmlFor={id} className="text-[13px] font-semibold">
        Motif du refus (envoyé à la personne)
      </Label>
      <textarea
        id={id}
        rows={3}
        value={comment}
        onChange={(event) => setComment(event.target.value)}
        aria-invalid={error ? true : undefined}
        className="rounded-[10px] border bg-background px-3 py-2 text-sm"
      />
      {error && <p className="text-[12.5px] font-semibold text-err">{error}</p>}
      <Button type="submit" variant="destructive" size="sm" className="w-fit" disabled={busy}>
        Refuser
      </Button>
    </form>
  );
}

function PendingCard({ release }: { release: PendingRelease }) {
  const queryClient = useQueryClient();
  const [rejecting, setRejecting] = useState(false);
  const { app } = release;
  const label = `${app.name} v${release.number}`;
  const done = (message: string) => {
    toast.success(message);
    void queryClient.invalidateQueries({ queryKey: ['releases', 'pending'] });
  };
  const approve = useMutation({
    mutationFn: () => apiJson<Release>(`/api/releases/${release.id}/approve`, { method: 'POST' }),
    onSuccess: () => done(`${label} approuvée, déploiement en cours`),
    onError: (error) => toast.error(errorMessage(error)),
  });
  const reject = useMutation({
    mutationFn: (comment: string) =>
      apiJson<Release>(`/api/releases/${release.id}/reject`, {
        method: 'POST',
        json: { comment },
      }),
    onSuccess: () => done(`${label} refusée`),
    onError: (error) => toast.error(errorMessage(error)),
  });
  const busy = approve.isPending || reject.isPending;

  return (
    <article aria-label={label} className="grid gap-3 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center gap-3">
        <AppTile id={app.id} type={app.type} />
        <div className="grid">
          <h3 className="text-base font-semibold">
            {app.name} <span className="text-muted-foreground">v{release.number}</span>
          </h3>
          <span className="font-mono text-xs">{app.hostname}</span>
        </div>
        <span className="flex-1" />
        <span className="text-[12.5px] text-muted-foreground">
          {typeLabels[app.type]} · {app.owner.slug} · {ago(release.updatedAt)}
        </span>
      </div>

      <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-sm">
        {release.prUrl && (
          <a
            href={`${release.prUrl}/files`}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-1"
          >
            <GitPullRequestIcon weight="fill" aria-hidden /> Voir le diff
          </a>
        )}
        {release.buildRunUrl && (
          <a
            href={release.buildRunUrl}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-1"
          >
            <PlayCircleIcon weight="fill" aria-hidden /> Voir le run CI
          </a>
        )}
      </div>

      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13px]">
        <dt className="text-muted-foreground">Zip</dt>
        <dd>{megabytes(release.archiveSize)}</dd>
        <dt className="text-muted-foreground">Image</dt>
        <dd className="font-mono text-[12px] [overflow-wrap:anywhere]">
          {release.imageDigest ?? '—'}
        </dd>
        {release.removedFiles.length > 0 && (
          <>
            <dt className="text-muted-foreground">Retirés</dt>
            <dd className="font-mono text-[12px] [overflow-wrap:anywhere]">
              {release.removedFiles.map((f) => f.path).join(', ')}
            </dd>
          </>
        )}
      </dl>
      <Env title="Variables de build" env={app.buildEnv} />
      <Env title="Variables d’exécution" env={app.runtimeEnv} />

      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={busy} onClick={() => approve.mutate()}>
          <CheckCircleIcon weight="fill" aria-hidden /> Approuver
        </Button>
        {!rejecting && (
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => setRejecting(true)}>
            <XCircleIcon weight="fill" aria-hidden /> Refuser…
          </Button>
        )}
      </div>
      {rejecting && <RejectForm busy={busy} onReject={(comment) => reject.mutate(comment)} />}
    </article>
  );
}

/** Admin review queue (PRD): oldest first, everything needed to decide on one screen. */
export function ReviewQueue() {
  const pending = useQuery({
    queryKey: ['releases', 'pending'],
    queryFn: () => apiJson<PendingRelease[]>('/api/releases/pending'),
    refetchInterval: 30_000,
  });
  if (pending.isError) return <p className="text-err">{errorMessage(pending.error)}</p>;
  if (!pending.data) return null;
  if (pending.data.length === 0)
    return <p className="text-muted-foreground">Rien à relire pour l’instant.</p>;
  return (
    <div className="grid gap-3">
      {pending.data.map((release) => (
        <PendingCard key={release.id} release={release} />
      ))}
    </div>
  );
}
