'use client';

import { ActiveSessions } from '@/components/active-sessions';
import { useSession } from '@/lib/session';

export default function AccountPage() {
  const { data: me } = useSession();
  return (
    <section className="mx-auto grid w-full max-w-2xl grid-cols-1 gap-4">
      <h1>Mon compte</h1>
      {me && (
        <p className="text-muted-foreground">
          {me.displayName} · {me.email}
        </p>
      )}
      <section className="grid grid-cols-1 content-start gap-3.5 panel p-[18px]">
        <h2>Appareils connectés</h2>
        <ActiveSessions />
      </section>
    </section>
  );
}
