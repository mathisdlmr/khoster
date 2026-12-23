'use client';

import { MoonIcon, SunIcon } from '@phosphor-icons/react';
import { useTheme } from 'next-themes';
import { Button } from '@/components/ui/button';

export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label="Changer de thème"
      onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
    >
      {/* Both icons rendered, CSS picks one: no hydration mismatch before the theme is known. */}
      <MoonIcon weight="bold" aria-hidden className="dark:hidden" />
      <SunIcon weight="bold" aria-hidden className="hidden dark:block" />
    </Button>
  );
}
