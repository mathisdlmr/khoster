import type { NestExpressApplication } from '@nestjs/platform-express';
import { httpMetrics } from './metrics';

/** Shared by main.ts and integration tests, so tests run the app exactly as deployed. */
export function configureApp(app: NestExpressApplication) {
  app.setGlobalPrefix('api');
  // Cloudflare → cloudflared → Traefik → pod: trust private hops only, so req.ip is the visitor
  // (rate limiting, audit) and a client-supplied X-Forwarded-For cannot spoof it.
  app.set('trust proxy', 'loopback, linklocal, uniquelocal');
  app.use(httpMetrics);
}
