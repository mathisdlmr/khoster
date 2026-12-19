import { CubeIcon } from '@phosphor-icons/react/ssr';
import { Chip } from '@/components/chip';
import { Nav } from '@/components/nav';

// Placeholder home until the session (task 7) and apps (M4) exist.
export default function HomePage() {
  return (
    <>
      <Nav />
      <main className="mx-auto grid w-[min(1100px,calc(100%-32px))] gap-9 pt-8 pb-20">
        <section>
          <h1>Salut. Ton premier site arrive bientôt.</h1>
          <div className="mt-3 flex flex-wrap gap-2">
            <Chip tone="muted" icon={CubeIcon}>
              Aucune app pour l&apos;instant
            </Chip>
          </div>
        </section>
      </main>
    </>
  );
}
