import Link from 'next/link';

export function Logo() {
  return (
    <Link
      href="/"
      aria-label="Khoster, accueil"
      className="flex w-fit items-center gap-2.5 text-xl font-bold text-foreground hover:no-underline"
    >
      <span
        aria-hidden
        className="grid size-9 place-items-center rounded-[10px] bg-primary pb-0.5 text-primary-foreground"
      >
        k
      </span>
      khoster
    </Link>
  );
}
