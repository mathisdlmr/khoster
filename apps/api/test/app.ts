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
import { InfisicalService } from '../src/infisical/infisical.service';
import { StorageService } from '../src/storage/storage.service';
import { FakeStorage } from './fake-storage';
import { startPostgres } from './postgres';

/**
 * The real app on throwaway Postgres and Redis containers. Start once per test file (beforeAll,
 * timeout 120 s). `controllers` adds test-only routes (e.g. an admin route for authz matrices).
 * Emails and gitops jobs are captured in `emails`, `tenantJobs`, `approveJobs`, `syncAppJobs`, `deleteAppJobs` and `deleteAccountJobs` instead of being queued; uploads
 * go to the in-memory `storage`.
 */
export async function startTestApp(options: { controllers?: Type[] } = {}) {
  const [pg, redis] = await Promise.all([startPostgres(), new RedisContainer('redis:8').start()]);
  process.env.DATABASE_URL = pg.url;
  process.env.REDIS_URL = redis.getConnectionUrl();

  const emails: SendEmailJob[] = [];
  const tenantJobs: string[] = [];
  const approveJobs: string[] = [];
  const syncAppJobs: string[] = [];
  const deleteAppJobs: string[] = [];
  const deleteAccountJobs: string[] = [];
  /** Fake Infisical: `/<user>/<app>/<KEY>` → value; `failing` makes every call throw. */
  const infisical = {
    secrets: new Map<string, string>(),
    deletedApps: [] as string[],
    deletedUsers: [] as string[],
    failing: false,
  };
  const infisicalCall = async (apply: () => void) => {
    if (infisical.failing) throw new Error('Infisical down');
    apply();
  };
  const storage = new FakeStorage();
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
    .useValue({
      createTenant: async (userId: string) => void tenantJobs.push(userId),
      syncTenant: async (userId: string) => void tenantJobs.push(userId),
      approveRelease: async (releaseId: string) => void approveJobs.push(releaseId),
      syncApp: async (appId: string) => void syncAppJobs.push(appId),
      deleteApp: async (appId: string) => void deleteAppJobs.push(appId),
      deleteAccount: async (userId: string) => void deleteAccountJobs.push(userId),
    })
    .overrideProvider(InfisicalService)
    .useValue({
      enabled: true,
      putSecret: (user: string, app: string, key: string, value: string) =>
        infisicalCall(() => infisical.secrets.set(`/${user}/${app}/${key}`, value)),
      deleteSecret: (user: string, app: string, key: string) =>
        infisicalCall(() => infisical.secrets.delete(`/${user}/${app}/${key}`)),
      deleteApp: (user: string, app: string) =>
        infisicalCall(() => infisical.deletedApps.push(`/${user}/${app}`)),
      deleteUser: (user: string) => infisicalCall(() => infisical.deletedUsers.push(user)),
    })
    .overrideProvider(StorageService)
    .useValue(storage.asService())
    .compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({
    logger: false,
    rawBody: true,
  });
  configureApp(app);
  await app.init();

  return {
    app,
    http: app.getHttpServer(),
    emails,
    tenantJobs,
    approveJobs,
    syncAppJobs,
    deleteAppJobs,
    deleteAccountJobs,
    infisical,
    storage,
    prisma: app.get(PrismaService),
    stop: async () => {
      await app.close();
      await Promise.all([pg.stop(), redis.stop()]);
    },
  };
}
