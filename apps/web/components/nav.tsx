'use client';

import type { PendingRelease, SessionUser } from '@khoster/contracts';
import { SignOutIcon } from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Logo } from '@/components/logo';
import { ThemeToggle } from '@/components/theme-toggle';
import { Button } from '@/components/ui/button';
import { apiJson } from '@/lib/api';

const links = [{ href: '/', label: 'Mes apps' }];
const adminLinks = [
  { href: '/admin/releases', label: 'Relecture' },
  { href: '/admin/users', label: 'Utilisateurs' },
  { href: '/admin/audit', label: 'Journal' },
];

/** Top bar (07-design-system.md), aligned on the content. Below 900 px the links get their own scrolling row. */
export function Nav({ user, onLogout }: { user?: SessionUser; onLogout?: () => void }) {
  const pathname = usePathname();
  const admin = user?.role === 'ADMIN';
  const items = admin ? [...links, ...adminLinks] : links;
  // Same query as the review queue: approving there updates the count here.
  const pending = useQuery({
    queryKey: ['releases', 'pending'],
    queryFn: () => apiJson<PendingRelease[]>('/api/releases/pending'),
    refetchInterval: 30_000,
    enabled: admin,
  });
  const waiting = pending.data?.length ?? 0;

  return (
    <header className="sticky top-0 z-10 border-b bg-background">
      <div className="mx-auto flex w-[min(1280px,calc(100%-32px))] flex-wrap items-center gap-x-7 py-3">
        <Logo />
        <nav
          aria-label="Navigation principale"
          className="flex gap-1 max-[900px]:order-last max-[900px]:mt-2 max-[900px]:-ml-3 max-[900px]:w-[calc(100%+12px)] max-[900px]:overflow-x-auto"
        >
          {items.map(({ href, label }) => {
            const active =
              href === '/'
                ? pathname === '/' || pathname.startsWith('/apps')
                : pathname.startsWith(href);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? 'page' : undefined}
                className="flex h-10 shrink-0 items-center gap-2 rounded-[10px] px-3 text-[15px] font-medium text-muted-foreground transition-colors hover:text-foreground hover:no-underline focus-visible:-outline-offset-3 aria-[current=page]:bg-card aria-[current=page]:text-foreground aria-[current=page]:shadow-(--shadow)"
              >
                {label}
                {href === '/admin/releases' && waiting > 0 && (
                  <span className="min-w-5 rounded-md bg-primary px-1.5 text-center text-[13px] leading-5 font-bold text-primary-foreground">
                    {waiting}
                    <span className="sr-only"> à relire</span>
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
        <div className="ml-auto flex items-center gap-1">
          {user && (
            <Link
              href="/account"
              title={`${user.displayName} (${user.email})`}
              aria-label="Mon compte"
              className="mr-2 flex items-center gap-2.5 text-[15px] font-medium text-foreground hover:no-underline"
            >
              <span className="grid size-9 place-items-center rounded-[10px] bg-muted font-bold">
                {user.displayName.charAt(0).toUpperCase()}
              </span>
              <span className="max-w-40 truncate max-[480px]:hidden">{user.displayName}</span>
            </Link>
          )}
          <ThemeToggle />
          {user && onLogout && (
            <Button variant="ghost" size="icon" aria-label="Se déconnecter" onClick={onLogout}>
              <SignOutIcon weight="bold" aria-hidden />
            </Button>
          )}
        </div>
      </div>
    </header>
  );
}
