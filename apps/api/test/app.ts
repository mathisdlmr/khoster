import type { Type } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { RedisContainer } from '@testcontainers/redis';
import type { SendEmailJob } from '../src/notifications/notifications.queue';
import { NotificationsService } from '../src/notifications/notifications.service';
import { AppModule } from '../src/app.module';
import { GitopsService } from '../src/gitops/gitops.service';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/prisma/prisma.service';
import { startPostgres } from './postgres';

/**
 * The real app on throwaway Postgres and Redis containers. Start once per test file (beforeAll,
 * timeout 120 s). `controllers` adds test-only routes (e.g. an admin route for authz matrices).
 * Emails and gitops jobs are captured in `emails` and `tenantJobs` instead of being queued.
 */
export async function startTestApp(options: { controllers?: Type[] } = {}) {
  const [pg, redis] = await Promise.all([startPostgres(), new RedisContainer('redis:8').start()]);
  process.env.DATABASE_URL = pg.url;
  process.env.REDIS_URL = redis.getConnectionUrl();

  const emails: SendEmailJob[] = [];
  const tenantJobs: string[] = [];
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
    controllers: options.controllers ?? [],
  })
    .overrideProvider(NotificationsService)
    .useValue({
      sendEmail: async (to: string, template: string, props: unknown) =>
        void emails.push({ to, template, props } as SendEmailJob),
    })
    .overrideProvider(GitopsService)
    .useValue({ createTenant: async (userId: string) => void tenantJobs.push(userId) })
    .compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
  configureApp(app);
  await app.init();

  return {
    app,
    http: app.getHttpServer(),
    emails,
    tenantJobs,
    prisma: app.get(PrismaService),
    stop: async () => {
      await app.close();
      await Promise.all([pg.stop(), redis.stop()]);
    },
  };
}
