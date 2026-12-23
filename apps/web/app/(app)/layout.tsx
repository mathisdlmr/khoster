'use client';

import { useQueryClient } from '@tanstack/react-query';
import { usePathname, useRouter } from 'next/navigation';
import { type ReactNode, useEffect } from 'react';
import { Nav } from '@/components/nav';
import { useLogout, useSession } from '@/lib/session';

/** Signed-in area: restores the session from the refresh cookie, or sends to /login. */
export default function AppLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const session = useSession();
  const logout = useLogout(queryClient);
  const user = session.data;

  useEffect(() => {
    if (session.isSuccess && !user) router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [session.isSuccess, user, router, pathname]);

  if (!user) return null;
  return (
    <>
      <Nav user={user} onLogout={logout} />
      <main className="mx-auto grid grid-cols-1 w-[min(1280px,calc(100%-32px))] gap-6 pt-7 pb-20">
        {children}
      </main>
    </>
  );
}
