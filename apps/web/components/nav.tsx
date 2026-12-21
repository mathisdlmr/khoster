'use client';

import type { SessionUser } from '@khoster/contracts';
import { SignOutIcon } from '@phosphor-icons/react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Logo } from '@/components/logo';
import { ThemeToggle } from '@/components/theme-toggle';
import { Button } from '@/components/ui/button';

const links = [{ href: '/', label: 'Mes apps' }];
const adminLinks = [
  { href: '/admin/releases', label: 'Relecture' },
  { href: '/admin/users', label: 'Utilisateurs' },
  { href: '/admin/audit', label: 'Journal' },
];

/** Floating pill nav (07-design-system.md). Links and the search label hide below 880 px. */
export function Nav({ user, onLogout }: { user?: SessionUser; onLogout?: () => void }) {
  const pathname = usePathname();
  const items = user?.role === 'ADMIN' ? [...links, ...adminLinks] : links;

  return (
    <header className="sticky top-3 z-10 mx-auto mt-3 flex w-[min(1100px,calc(100%-32px))] items-center gap-3 rounded-full border bg-card py-1.5 pr-1.5 pl-3.5">
      <Logo />
      <nav aria-label="Navigation principale" className="ml-3 flex gap-0.5 max-[880px]:hidden">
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
              className="rounded-full px-3 py-1.5 font-normal text-muted-foreground hover:bg-muted hover:no-underline aria-[current=page]:bg-muted aria-[current=page]:font-semibold aria-[current=page]:text-foreground"
            >
              {label}
            </Link>
          );
        })}
      </nav>
      <div className="flex-1" />
      <ThemeToggle />
      {user && (
        <>
          <Link
            href="/account"
            title={`${user.displayName} (${user.email})`}
            aria-label="Mon compte"
            className="grid size-[34px] place-items-center rounded-full bg-c3 font-semibold text-tile-fg hover:no-underline"
          >
            {user.displayName.charAt(0).toUpperCase()}
          </Link>
          {onLogout && (
            <Button variant="secondary" size="icon" aria-label="Se déconnecter" onClick={onLogout}>
              <SignOutIcon weight="fill" aria-hidden />
            </Button>
          )}
        </>
      )}
    </header>
  );
}
