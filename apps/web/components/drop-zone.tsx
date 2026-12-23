'use client';

import { UPLOAD_LIMITS } from '@khoster/contracts';
import { CloudArrowUpIcon } from '@phosphor-icons/react';
import { cn } from 'cn';
import { type DragEvent, useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { megabytes } from '@/lib/format';

/**
 * Dashed zone (07-design-system.md): click, keyboard (the hidden input keeps the focus, the zone
 * shows it) or drag and drop. Checks the extension and the size, then waits for the button: a
 * dropped zip is not sent until the user confirms. Remount it (key) to clear the chosen file.
 */
export function DropZone({
  onSend,
  busy,
  sendLabel,
}: {
  onSend: (file: File) => void;
  busy: boolean;
  sendLabel: string;
}) {
  const id = useId();
  const [over, setOver] = useState(false);
  const [error, setError] = useState<string>();
  const [file, setFile] = useState<File>();

  const pick = (file: File | undefined) => {
    if (!file || busy) return;
    if (!file.name.toLowerCase().endsWith('.zip')) return setError('Choisis un fichier .zip.');
    if (file.size > UPLOAD_LIMITS.zipBytes) {
      return setError(
        `Ton zip fait ${megabytes(file.size)}, la limite est ${megabytes(UPLOAD_LIMITS.zipBytes)}.`,
      );
    }
    setError(undefined);
    setFile(file);
  };
  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    pick(event.dataTransfer.files[0]);
  };

  return (
    <div className="grid gap-2">
      <label
        htmlFor={id}
        onDragOver={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        className={cn(
          'relative grid cursor-pointer content-center justify-items-center gap-2.5 rounded-xl border-2 border-dashed border-[color-mix(in_srgb,var(--primary)_45%,var(--border))] bg-card px-5 py-8 text-center transition-colors duration-150',
          'hover:bg-[color-mix(in_srgb,var(--primary)_7%,var(--card))] has-[:focus-visible]:bg-[color-mix(in_srgb,var(--primary)_7%,var(--card))] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-primary',
          over && 'bg-[color-mix(in_srgb,var(--primary)_7%,var(--card))]',
          busy && 'cursor-progress opacity-70',
        )}
      >
        <input
          id={id}
          type="file"
          accept=".zip,application/zip"
          disabled={busy}
          className="absolute size-px opacity-0"
          onChange={(event) => {
            pick(event.target.files?.[0]);
            event.target.value = ''; // the same file can be picked again
          }}
        />
        <span className="grid size-[52px] place-items-center rounded-full bg-info-bg text-info">
          <CloudArrowUpIcon
            weight="bold"
            aria-hidden
            className={cn('size-[26px]', busy && 'animate-pulse-status')}
          />
        </span>
        <strong className="text-[19px] leading-tight font-bold">
          {busy ? 'Envoi en cours…' : file ? 'Le zip a bien été chargé' : 'Lâche ton zip ici'}
        </strong>
        {file ? (
          <span className="text-sm text-muted-foreground">
            <span className="font-mono">{file.name}</span> ({megabytes(file.size)}). Clique à
            nouveau sur la zone pour en choisir un autre.
          </span>
        ) : (
          <span className="text-sm text-muted-foreground">
            Ou clique pour le choisir. On s&apos;occupe du build, l&apos;admin relit, et c&apos;est
            en ligne.
          </span>
        )}
      </label>
      {file && (
        <Button className="w-fit justify-self-end" disabled={busy} onClick={() => onSend(file)}>
          {sendLabel}
        </Button>
      )}
      {error && (
        <p role="alert" className="text-sm font-semibold text-err">
          {error}
        </p>
      )}
    </div>
  );
}
