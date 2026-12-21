import path from 'node:path';
import type { NextConfig } from 'next';

const config: NextConfig = {
  // Self-contained server for the container image (apps/web/Dockerfile). Traced from the monorepo
  // root so the workspace packages (@khoster/contracts) are copied too.
  output: 'standalone',
  outputFileTracingRoot: path.join(import.meta.dirname, '../..'),
  // Tailwind CSS v4 through its Turbopack loader (Next.js docs, getting-started/css).
  turbopack: { rules: { '*.css': { loaders: ['@tailwindcss/turbopack'] } } },
  // Dev and e2e only: in production the Ingress routes /api to the api Service (same origin, no
  // CORS), so the production image is built without API_URL. The e2e test sets it on a `next build`.
  // Tenant sites are same-site with the dashboard: framed, it would carry the session (clickjacking).
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
        ],
      },
    ];
  },
  async rewrites() {
    const api =
      process.env.API_URL ??
      (process.env.NODE_ENV === 'production' ? undefined : 'http://localhost:3001');
    if (!api) return [];
    return [{ source: '/api/:path*', destination: `${api}/api/:path*` }];
  },
};

export default config;
