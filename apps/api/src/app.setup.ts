import type { NestExpressApplication } from '@nestjs/platform-express';
import { httpMetrics } from './metrics';

/** Shared by main.ts and integration tests, so tests run the app exactly as deployed. */
export function configureApp(app: NestExpressApplication) {
  app.setGlobalPrefix('api');
  // Cloudflare → cloudflared → Traefik → pod: trust private hops only, so req.ip is the visitor
  // (rate limiting, audit) and a client-supplied X-Forwarded-For cannot spoof it.
  app.set('trust proxy', 'loopback, linklocal, uniquelocal');
  app.use(httpMetrics);
  // Tenant sites are same-site: a framed dashboard would carry the session (clickjacking).
  app.use(
    (_req: unknown, res: { setHeader(name: string, value: string): void }, next: () => void) => {
      res.setHeader('X-Frame-Options', 'DENY');
      res.setHeader('Content-Security-Policy', "frame-ancestors 'none'");
      next();
    },
  );
}
