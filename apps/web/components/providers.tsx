'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from 'next-themes';
import { type ReactNode, useState } from 'react';
import { z } from 'zod';
import { Toaster } from '@/components/ui/sonner';

// Default validation messages in French; contract schemas set their own where it matters.
z.config(z.locales.fr());

export function Providers({ children }: { children: ReactNode }) {
  // One client per browser tab (useState keeps it across re-renders). Not session state.
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
      }),
  );
  return (
    // Light by default, dark on demand or via prefers-color-scheme (07-design-system.md).
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      <QueryClientProvider client={queryClient}>
        {children}
        <Toaster position="bottom-right" />
      </QueryClientProvider>
    </ThemeProvider>
  );
}
