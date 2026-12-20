import type { ReleaseStatus } from '@khoster/contracts';
import {
  CheckCircleIcon,
  HammerIcon,
  HourglassMediumIcon,
  type Icon,
  MinusCircleIcon,
  RocketLaunchIcon,
  XCircleIcon,
} from '@phosphor-icons/react';
import { Chip } from '@/components/chip';
import { statusMeta, type Tone } from '@/lib/releases';

const icons: Record<Tone, Icon> = {
  ok: CheckCircleIcon,
  info: HammerIcon,
  warn: HourglassMediumIcon,
  err: XCircleIcon,
  muted: MinusCircleIcon,
};

export function ReleaseChip({ status }: { status: ReleaseStatus }) {
  const { label, tone, pulse } = statusMeta[status];
  const icon = status === 'APPROVED' || status === 'DEPLOYING' ? RocketLaunchIcon : icons[tone];
  return (
    <Chip tone={tone} icon={icon} pulse={pulse}>
      {label}
    </Chip>
  );
}
