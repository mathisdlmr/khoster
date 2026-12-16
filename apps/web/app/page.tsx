'use client';

import { healthResponseSchema, type HealthResponse } from '@khoster/contracts';
import { useEffect, useState } from 'react';

export default function HomePage() {
  const [health, setHealth] = useState<HealthResponse | 'error' | null>(null);

  useEffect(() => {
    fetch('/api/health')
      .then((res) => res.json())
      .then((body) => setHealth(healthResponseSchema.parse(body)))
      .catch(() => setHealth('error'));
  }, []);

  return (
    <main>
      <h1>Khoster</h1>
      <p>
        API : {health === null ? 'chargement…' : health === 'error' ? 'injoignable' : health.status}
      </p>
    </main>
  );
}
