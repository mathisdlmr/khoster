import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { Logo } from '@/components/logo';
import { ThemeToggle } from '@/components/theme-toggle';

// Invitation and reset links carry a one-time token in the URL: never leak it through Referer.
export const metadata: Metadata = { referrer: 'no-referrer' };

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto flex min-h-dvh w-[min(420px,calc(100%-32px))] flex-col justify-center gap-6 py-10">
      <main className="panel grid gap-5 p-7">
        <div className="flex items-center justify-between">
          <Logo />
          <ThemeToggle />
        </div>
        {children}
      </main>
    </div>
  );
}
