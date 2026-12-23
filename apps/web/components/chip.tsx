import type { Icon } from '@phosphor-icons/react';
import { cn } from 'cn';
import type { ReactNode } from 'react';

const tones = {
  ok: 'bg-ok-bg text-ok',
  info: 'bg-info-bg text-info',
  warn: 'bg-warn-bg text-warn',
  err: 'bg-err-bg text-err',
  muted: 'bg-muted text-muted-foreground',
} as const;

/** Status chip: tinted background + text colour + icon + label, never colour alone. */
export function Chip({
  tone,
  icon: IconComponent,
  pulse,
  children,
}: {
  tone: keyof typeof tones;
  icon: Icon;
  /** Ongoing status (build, deploy): the icon pulses. */
  pulse?: boolean;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full py-1 pr-[11px] pl-[7px] text-sm font-semibold whitespace-nowrap',
        tones[tone],
      )}
    >
      <IconComponent
        weight="bold"
        aria-hidden
        className={cn('size-4', pulse && 'animate-pulse-status')}
      />
      {children}
    </span>
  );
}
