'use client';

import { ReviewQueue } from '@/components/review-queue';
import { useSession } from '@/lib/session';

export default function AdminReleasesPage() {
  const { data: me } = useSession();
  if (me?.role !== 'ADMIN') return <p>Cette page est réservée à l&apos;admin.</p>;
  return (
    <section className="mx-auto grid w-full max-w-[680px] gap-4">
      <h1>Relecture</h1>
      <ReviewQueue />
    </section>
  );
}
