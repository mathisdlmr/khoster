'use client';

import { ActiveSessions } from '@/components/active-sessions';
import { useSession } from '@/lib/session';

export default function AccountPage() {
  const { data: me } = useSession();
  return (
    <section className="mx-auto grid max-w-2xl gap-4">
      <h1>Mon compte</h1>
      {me && (
        <p className="text-muted-foreground">
          {me.displayName} · {me.email}
        </p>
      )}
      <section className="grid content-start gap-3.5 rounded-xl border bg-card p-4">
        <h2>Appareils connectés</h2>
        <ActiveSessions />
      </section>
    </section>
  );
}
