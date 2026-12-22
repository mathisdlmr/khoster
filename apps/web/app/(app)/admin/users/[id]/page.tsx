'use client';

import type { AdminUser, App } from '@khoster/contracts';
import { ArrowLeftIcon } from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { AppCard } from '@/components/app-card';
import { apiJson } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { useSession } from '@/lib/session';

/** One account seen by the admin: its apps (and, later on the page, its quota). */
export default function AdminUserPage() {
  const { id } = useParams<{ id: string }>();
  const { data: me } = useSession();
  const admin = me?.role === 'ADMIN';
  const users = useQuery({
    queryKey: ['users'],
    queryFn: () => apiJson<AdminUser[]>('/api/users'),
    enabled: admin,
  });
  const apps = useQuery({
    queryKey: ['users', id, 'apps'],
    queryFn: () => apiJson<App[]>(`/api/users/${id}/apps`),
    enabled: admin,
  });
  if (!admin) return <p>Cette page est réservée à l&apos;admin.</p>;
  const user = users.data?.find((u) => u.id === id);
  return (
    <section className="grid gap-4">
      <Link
        href="/admin/users"
        className="flex w-fit items-center gap-1.5 text-[13px] text-muted-foreground"
      >
        <ArrowLeftIcon weight="fill" aria-hidden /> Utilisateurs
      </Link>
      {user && (
        <div className="grid">
          <h1>{user.displayName}</h1>
          <span className="font-mono text-[12px] text-muted-foreground">
            {user.slug} · {user.email}
          </span>
        </div>
      )}
      <section className="grid gap-3">
        <h2>Apps</h2>
        {apps.isError && <p className="text-err">{errorMessage(apps.error)}</p>}
        {apps.data?.length === 0 && <p className="text-muted-foreground">Aucune app.</p>}
        {apps.data && apps.data.length > 0 && (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3">
            {apps.data.map((app) => (
              <AppCard key={app.id} app={app} />
            ))}
          </div>
        )}
      </section>
    </section>
  );
}
