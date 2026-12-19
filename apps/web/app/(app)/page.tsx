'use client';

import { CubeIcon } from '@phosphor-icons/react';
import { Chip } from '@/components/chip';
import { useSession } from '@/lib/session';

// Apps arrive in M4; until then the home only greets.
export default function HomePage() {
  const { data: user } = useSession();
  return (
    <section>
      <h1>Salut {user?.displayName}.</h1>
      <div className="mt-3 flex flex-wrap gap-2">
        <Chip tone="muted" icon={CubeIcon}>
          Aucune app pour l&apos;instant
        </Chip>
      </div>
    </section>
  );
}
