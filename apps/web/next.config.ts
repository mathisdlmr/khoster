import type { NextConfig } from 'next';

const config: NextConfig = {
  // Tailwind CSS v4 through its Turbopack loader (Next.js docs, getting-started/css).
  turbopack: { rules: { '*.css': { loaders: ['@tailwindcss/turbopack'] } } },
  // Dev only: in production the Ingress routes /api to the api Service (same origin, no CORS).
  async rewrites() {
    if (process.env.NODE_ENV === 'production') return [];
    const api = process.env.API_URL ?? 'http://localhost:3001';
    return [{ source: '/api/:path*', destination: `${api}/api/:path*` }];
  },
};

export default config;
