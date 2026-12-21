import type { Queue } from 'bullmq';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FakeGitHub } from '../../test/fake-github';
import { startPostgres } from '../../test/postgres';
import type { ClusterService } from '../cluster/cluster.service';
import type { Config } from '../config';
import type { ReleaseStatus } from '../generated/prisma/client';
import type { GitopsService } from '../gitops/gitops.service';
import type { ReleaseNotifier } from '../notifications/release-notifier';
import { PrismaService } from '../prisma/prisma.service';
import type { AppCr } from './deployment';
import { ReleaseReconciler } from './reconcile';

let prisma: PrismaService;
let stop: () => Promise<void>;
let seq = 0;

beforeAll(async () => {
  const pg = await startPostgres();
  stop = pg.stop;
  prisma = new PrismaService({ DATABASE_URL: pg.url } as Config);
}, 120_000);
afterAll(async () => {
  await prisma.$disconnect();
  await stop();
});

const digest = (c: string) => `sha256:${c.repeat(64)}`;

/** A tenant and its app, a reconciler over fakes, and a helper to add releases. */
async function setup(options: { clusterChecks?: boolean } = {}) {
  const slug = `owner${++seq}`;
  const user = await prisma.user.create({
    data: { email: `${slug}@example.com`, slug, displayName: slug, passwordHash: 'x' },
  });
  let apps = 0;
  /** Releases are open one at a time per app: each open release of a test gets its own app. */
  const newApp = () =>
    prisma.app.create({
      data: {
        ownerId: user.id,
        slug: `site${++apps}`,
        name: 'Site',
        type: 'STATIC',
        hostname: `site${apps}-${slug}.example`,
      },
    });
  const app = await newApp();
  const crs = new Map<string, AppCr | Error>();
  const cluster = {
    getApp: async (namespace: string, name: string) => {
      const cr = crs.get(`${namespace}/${name}`);
      if (cr instanceof Error) throw cr;
      return cr;
    },
  } as unknown as ClusterService;
  const approvals: string[] = [];
  const gitops = {
    approveRelease: async (id: string) => void approvals.push(id),
  } as unknown as GitopsService;
  const queued: { name: string; data: unknown }[] = [];
  const queue = {
    add: async (name: string, data: unknown) => void queued.push({ name, data }),
  } as unknown as Queue;
  const github = new FakeGitHub();
  const config = { CLUSTER_CHECKS: options.clusterChecks ?? true } as Config;
  const notified: { releaseId: string; kind: string }[] = [];
  const notifier = {
    notify: async (releaseId: string, kind: string) => void notified.push({ releaseId, kind }),
  } as unknown as ReleaseNotifier;
  const reconciler = new ReleaseReconciler(
    prisma,
    cluster,
    github.asService(),
    gitops,
    config,
    queue,
    notifier,
  );

  let number = 0;
  /** A release in `status` since `minutesAgo` minutes, on `on` (the first app by default). */
  const release = async (
    status: ReleaseStatus,
    minutesAgo = 0,
    options: { on?: { id: string }; headSha?: string } = {},
  ) => {
    const r = await prisma.release.create({
      data: {
        appId: (options.on ?? app).id,
        number: ++number,
        createdBy: user.id,
        status,
        imageRef: `ghcr.io/acme/khoster-apps/${slug}-site`,
        imageDigest: digest(String(number % 10)),
        // Unique across tests: reconcile() sees every release of the shared database.
        headSha: options.headSha ?? `${slug}-head${number}`,
      },
    });
    // updatedAt is set by Prisma on every write: backdate it in SQL.
    await prisma.$executeRaw`UPDATE releases SET updated_at = now() - make_interval(mins => ${minutesAgo}) WHERE id = ${r.id}::uuid`;
    return {
      id: r.id,
      image: `${r.imageRef}@${r.imageDigest}`,
      get: () =>
        prisma.release.findUniqueOrThrow({
          where: { id: r.id },
          include: { events: { orderBy: { createdAt: 'asc' } } },
        }),
    };
  };
  const cr = (image: string, ready?: { status: 'True' | 'False'; reason: string }): AppCr => ({
    metadata: { generation: 3 },
    spec: { image },
    status: {
      observedImage: ready?.status === 'True' ? image : undefined,
      conditions: ready ? [{ type: 'Ready', ...ready, observedGeneration: 3 }] : [],
    },
  });
  const setCr = (value: AppCr | Error) => crs.set(`tenant-${slug}/site1`, value);
  return { app, newApp, slug, reconciler, release, cr, setCr, approvals, queued, github, notified };
}

describe('reconcile-releases', () => {
  it('puts a ready release LIVE, supersedes the previous one and points the app at it', async () => {
    const t = await setup();
    const previous = await t.release('LIVE', 60);
    await prisma.app.update({ where: { id: t.app.id }, data: { currentReleaseId: previous.id } });
    const next = await t.release('DEPLOYING', 1);
    t.setCr(t.cr(next.image, { status: 'True', reason: 'DeploymentAvailable' }));

    await t.reconciler.reconcile();

    expect((await next.get()).status).toBe('LIVE');
    expect((await next.get()).events.at(-1)).toMatchObject({
      fromStatus: 'DEPLOYING',
      toStatus: 'LIVE',
    });
    expect((await previous.get()).status).toBe('SUPERSEDED');
    const app = await prisma.app.findUniqueOrThrow({ where: { id: t.app.id } });
    expect(app.currentReleaseId).toBe(next.id);
    expect(t.notified).toEqual([{ releaseId: next.id, kind: 'live' }]);
    await t.reconciler.reconcile(); // already LIVE: no second email
    expect(t.notified).toHaveLength(1);
  });

  it('fails a release whose rollout failed and keeps the app on the previous one', async () => {
    const t = await setup();
    const previous = await t.release('LIVE', 60);
    await prisma.app.update({ where: { id: t.app.id }, data: { currentReleaseId: previous.id } });
    const next = await t.release('DEPLOYING', 1);
    t.setCr(t.cr(next.image, { status: 'False', reason: 'RolloutFailed' }));

    await t.reconciler.reconcile();

    expect(await next.get()).toMatchObject({
      status: 'DEPLOY_FAILED',
      failureReason: expect.stringContaining('L’ancienne continue d’être servie'),
    });
    expect((await previous.get()).status).toBe('LIVE');
    const app = await prisma.app.findUniqueOrThrow({ where: { id: t.app.id } });
    expect(app.currentReleaseId).toBe(previous.id);
    expect(t.notified).toEqual([{ releaseId: next.id, kind: 'deployFailed' }]);
  });

  it('waits on a rollout in progress, fails it after 10 minutes', async () => {
    const t = await setup();
    const recent = await t.release('DEPLOYING', 2);
    t.setCr(t.cr(recent.image, { status: 'False', reason: 'RollingOut' }));
    await t.reconciler.reconcile();
    expect((await recent.get()).status).toBe('DEPLOYING');

    const u = await setup();
    const old = await u.release('DEPLOYING', 11);
    await u.reconciler.reconcile(); // no CR at all
    expect((await old.get()).status).toBe('DEPLOY_FAILED');
  });

  it('leaves DEPLOYING releases alone without a cluster to read (dev)', async () => {
    const t = await setup({ clusterChecks: false });
    const r = await t.release('DEPLOYING', 30);
    await t.reconciler.reconcile();
    expect((await r.get()).status).toBe('DEPLOYING');
  });

  it('queues an approval again once it has waited a minute', async () => {
    const t = await setup();
    const fresh = await t.release('APPROVED', 0);
    await t.reconciler.reconcile();
    expect(t.approvals).not.toContain(fresh.id);

    const u = await setup();
    const stale = await u.release('APPROVED', 2);
    await u.reconciler.reconcile();
    expect(u.approvals).toContain(stale.id);
  });

  it('catches up on a build whose webhook was lost', async () => {
    const t = await setup();
    const run = (id: number, status: string, conclusion: string | null) => ({
      id: id + seq * 100,
      status,
      conclusion,
      html_url: `https://run/${id}`,
    });
    const fresh = await t.release('BUILDING', 5, { headSha: `${t.slug}-fresh` });
    t.github.runs.set(`${t.slug}-fresh`, [run(3, 'completed', 'success')]);
    const succeeded = await t.release('BUILDING', 20, {
      on: await t.newApp(),
      headSha: `${t.slug}-ok`,
    });
    // Most recent first: the success after a failed attempt wins.
    t.github.runs.set(`${t.slug}-ok`, [
      run(2, 'completed', 'success'),
      run(1, 'completed', 'failure'),
    ]);
    const failed = await t.release('BUILDING', 20, {
      on: await t.newApp(),
      headSha: `${t.slug}-ko`,
    });
    t.github.runs.set(`${t.slug}-ko`, [run(4, 'completed', 'failure')]);
    const running = await t.release('BUILDING', 20, {
      on: await t.newApp(),
      headSha: `${t.slug}-run`,
    });
    t.github.runs.set(`${t.slug}-run`, [run(5, 'in_progress', null)]);

    await t.reconciler.reconcile();

    const recorded = t.queued.filter((q) => q.name === 'record-build').map((q) => q.data);
    expect(recorded).toContainEqual({
      releaseId: succeeded.id,
      runId: 2 + seq * 100,
      runUrl: 'https://run/2',
    });
    expect(recorded.map((d) => (d as { releaseId: string }).releaseId)).not.toContain(fresh.id);
    expect(t.notified).toContainEqual({ releaseId: failed.id, kind: 'buildFailed' });
    expect(await failed.get()).toMatchObject({
      status: 'BUILD_FAILED',
      buildRunUrl: 'https://run/4',
    });
    expect((await running.get()).status).toBe('BUILDING');
  });

  it('goes on with the other releases when one of them fails', async () => {
    const t = await setup();
    await t.release('DEPLOYING', 1); // its CR read fails
    t.setCr(new Error('Kubernetes API: timeout'));
    const approved = await t.release('APPROVED', 5, { on: await t.newApp() });
    await expect(t.reconciler.reconcile()).resolves.toBeUndefined();
    expect(t.approvals).toContain(approved.id);
  });
});
