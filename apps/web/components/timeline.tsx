import type { ReleaseDetails } from '@khoster/contracts';
import {
  CheckCircleIcon,
  FileZipIcon,
  GlobeIcon,
  HammerIcon,
  type Icon,
  RocketLaunchIcon,
  ShieldCheckIcon,
  XCircleIcon,
} from '@phosphor-icons/react';
import { cn } from 'cn';
import { clock } from '@/lib/format';
import { type StepKey, timeline } from '@/lib/releases';

const icons: Record<StepKey, Icon> = {
  upload: FileZipIcon,
  check: CheckCircleIcon,
  build: HammerIcon,
  review: ShieldCheckIcon,
  deploy: RocketLaunchIcon,
  live: GlobeIcon,
};

const stateLabels = { done: 'terminée', now: 'en cours', failed: 'interrompue', todo: 'à venir' };

/** Vertical timeline (07-design-system.md): 2 px rule between steps, green once passed. */
export function Timeline({ release }: { release: ReleaseDetails }) {
  const steps = timeline(release);
  return (
    <ol className="grid">
      {steps.map((step, i) => {
        const StepIcon = step.state === 'failed' ? XCircleIcon : icons[step.key];
        return (
          <li key={step.key} className="relative grid grid-cols-[28px_1fr] gap-3 pb-3 last:pb-0">
            {i < steps.length - 1 && (
              <span
                aria-hidden
                className={cn(
                  'absolute top-[30px] bottom-0.5 left-[13px] w-0.5 rounded-full',
                  step.state === 'done' ? 'bg-ok-bg' : 'bg-muted',
                )}
              />
            )}
            <span
              className={cn(
                'grid size-7 place-items-center rounded-[9px]',
                step.state === 'done' && 'bg-ok-bg text-ok',
                step.state === 'now' && 'bg-info-bg text-info',
                step.state === 'failed' && 'bg-err-bg text-err',
                step.state === 'todo' && 'bg-muted text-muted-foreground',
              )}
            >
              <StepIcon
                weight="fill"
                aria-hidden
                className={cn('size-[15px]', step.state === 'now' && 'animate-pulse-status')}
              />
            </span>
            <div className="grid">
              <b className="font-semibold">
                {step.title}
                <span className="sr-only"> : {stateLabels[step.state]}</span>
              </b>
              <small
                className={cn(
                  'text-[13px] text-muted-foreground',
                  step.state === 'failed' && 'text-err',
                )}
              >
                {step.detail ?? (step.at ? clock(step.at) : step.state === 'todo' ? 'À venir' : '')}
              </small>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
