'use client';

import { AuditLog } from '@/components/audit-log';
import { useSession } from '@/lib/session';

export default function AdminAuditPage() {
  const { data: me } = useSession();
  if (me?.role !== 'ADMIN') return <p>Cette page est réservée à l&apos;admin.</p>;
  return (
    <section className="mx-auto grid w-full max-w-4xl gap-4">
      <h1>Journal</h1>
      <AuditLog />
    </section>
  );
}
