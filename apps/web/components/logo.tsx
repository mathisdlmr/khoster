import Link from 'next/link';

/** Logo from docs/design/reference.html: four pastel dots, one per app tile colour. */
export function Logo() {
  return (
    <Link
      href="/"
      aria-label="Khoster, accueil"
      className="flex items-center gap-2 text-lg font-semibold tracking-[-0.03em] text-foreground hover:no-underline"
    >
      <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
        <rect width="28" height="28" rx="9" fill="var(--primary)" />
        <circle cx="10" cy="10" r="3.2" fill="var(--c1)" />
        <circle cx="18" cy="10" r="3.2" fill="var(--c2)" />
        <circle cx="10" cy="18" r="3.2" fill="var(--c4)" />
        <circle cx="18" cy="18" r="3.2" fill="var(--c3)" />
      </svg>
      khoster
    </Link>
  );
}
