'use client';

import { MoonIcon, SunIcon } from '@phosphor-icons/react';
import { useTheme } from 'next-themes';
import { Button } from '@/components/ui/button';

export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  return (
    <Button
      variant="secondary"
      size="icon"
      aria-label="Changer de thème"
      onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
    >
      {/* Both icons rendered, CSS picks one: no hydration mismatch before the theme is known. */}
      <MoonIcon weight="fill" aria-hidden className="dark:hidden" />
      <SunIcon weight="fill" aria-hidden className="hidden dark:block" />
    </Button>
  );
}
