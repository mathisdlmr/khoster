import type { NextConfig } from 'next';

const config: NextConfig = {
  // Tailwind CSS v4 through its Turbopack loader (Next.js docs, getting-started/css).
  turbopack: { rules: { '*.css': { loaders: ['@tailwindcss/turbopack'] } } },
  // Dev and e2e only: in production the Ingress routes /api to the api Service (same origin, no
  // CORS), so the production image is built without API_URL. The e2e test sets it on a `next build`.
  async rewrites() {
    const api =
      process.env.API_URL ??
      (process.env.NODE_ENV === 'production' ? undefined : 'http://localhost:3001');
    if (!api) return [];
    return [{ source: '/api/:path*', destination: `${api}/api/:path*` }];
  },
};

export default config;
