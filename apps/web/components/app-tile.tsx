import type { AppType } from '@khoster/contracts';
import { AtomIcon, FileHtmlIcon, TriangleIcon } from '@phosphor-icons/react';
import { cn } from 'cn';

const colours = ['bg-c1 text-c1-fg', 'bg-c2 text-c2-fg', 'bg-c3 text-c3-fg', 'bg-c4 text-c4-fg'];
export const typeIcons = { STATIC: FileHtmlIcon, REACT: AtomIcon, NEXTJS: TriangleIcon };
export const typeLabels: Record<AppType, string> = {
  STATIC: 'Site statique',
  REACT: 'React',
  NEXTJS: 'Next.js',
};

/** Stable colour per app (07-design-system.md: hash(app.id) % 4). */
function colour(id: string): string {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return colours[Math.abs(hash) % colours.length]!;
}

/** Coloured disc with the icon of the app type. */
export function AppTile({
  id,
  type,
  className,
}: {
  id: string;
  type: AppType;
  className?: string;
}) {
  const Icon = typeIcons[type];
  return (
    <span
      className={cn('grid size-12 shrink-0 place-items-center rounded-full', colour(id), className)}
    >
      <Icon weight="bold" aria-hidden className="size-[45%]" />
    </span>
  );
}
