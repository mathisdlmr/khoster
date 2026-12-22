import type { Job } from 'bullmq';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FakeGitHub } from '../../test/fake-github';
import { FakeStorage } from '../../test/fake-storage';
import { startPostgres } from '../../test/postgres';
import { makeZip, type ZipEntry } from '../../test/zip';
import type { Config } from '../config';
import type { AppType, ReleaseStatus } from '../generated/prisma/client';
import type { ArgoCdService } from '../argocd/argocd.service';
import { GitopsProcessor } from '../gitops/gitops.processor';
import { PrismaService } from '../prisma/prisma.service';
import type { ReleaseNotifier } from '../notifications/release-notifier';
import type { ReleaseReconciler } from './reconcile';
import type { Redis } from 'ioredis';
import { MAX_BINARY_FILES } from './push-release';
import { ReleasesProcessor } from './releases.processor';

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

const config = { WEB_URL: 'https://khoster.example' } as Config;

/** In-memory Redis: just the counters of the blob budget. */
function fakeRedis(counters = new Map<string, number>()) {
  const incr = (key: string, by: number) => {
    counters.set(key, (counters.get(key) ?? 0) + by);
    return counters.get(key)!;
  };
  const redis = {
    multi: () => {
      const results: [null, number][] = [];
      const chain = {
        incrby: (key: string, by: number) => (results.push([null, incr(key, by)]), chain),
        expire: () => chain,
        exec: async () => results,
      };
      return chain;
    },
    decrby: async (key: string, by: number) => incr(key, -by),
  };
  return { redis: redis as unknown as Redis, counters };
}

/** A tenant, its app and a release UPLOADED with `zip` in storage. */
async function setup(
  type: AppType,
  zip: ZipEntry[],
  options: { status?: ReleaseStatus; outputDir?: string; counters?: Map<string, number> } = {},
) {
  const github = new FakeGitHub();
  const storage = new FakeStorage();
  const notified: { releaseId: string; kind: string }[] = [];
  const notifier = {
    notify: async (releaseId: string, kind: string) => void notified.push({ releaseId, kind }),
  } as unknown as ReleaseNotifier;
  const processor = new ReleasesProcessor(
    prisma,
    github.asService(),
    storage.asService(),
    config,
    {} as ReleaseReconciler, // reconcile-releases is tested in reconcile.int.test.ts
    notifier,
    fakeRedis(options.counters).redis,
  );
  const slug = `tenant${++seq}`;
  const user = await prisma.user.create({
    data: { email: `${slug}@example.com`, slug, displayName: 'Alice Doe', passwordHash: 'x' },
  });
  const app = await prisma.app.create({
    data: {
      ownerId: user.id,
      slug: 'site',
      name: 'Site',
      type,
      hostname: `site-${slug}.example`,
      outputDir: options.outputDir,
      envVars: { create: [{ key: 'VITE_API', scope: 'BUILD', value: 'https://api.example' }] },
    },
  });
  const newRelease = async (
    number: number,
    entries: ZipEntry[],
    status: ReleaseStatus = 'UPLOADED',
  ) => {
    const release = await prisma.release.create({
      data: { appId: app.id, number, createdBy: user.id, status, archiveSize: 1 },
    });
    const archiveKey = `${release.id}.zip`;
    await storage.objects.set(archiveKey, makeZip(entries));
    await prisma.release.update({ where: { id: release.id }, data: { archiveKey } });
    return release.id;
  };
  const releaseId = await newRelease(1, zip, options.status);
  const run = (name: string, id = releaseId, attemptsMade = 0, extra: object = {}) =>
    processor.process({
      id: '1',
      name,
      data: { releaseId: id, ...extra },
      attemptsMade,
      opts: { attempts: 3 },
    } as Job);
  const builds = github.repo(github.builds);
  const folder = `tenants/${slug}/site`;
  const release = (id = releaseId) =>
    prisma.release.findUniqueOrThrow({
      where: { id },
      include: { events: { orderBy: { createdAt: 'asc' } } },
    });
  return {
    user,
    github,
    storage,
    builds,
    slug,
    folder,
    releaseId,
    run,
    release,
    newRelease,
    app,
    notified,
  };
}

const staticSite: ZipEntry[] = [
  { name: 'site/index.html', data: '<h1>hi</h1>' },
  { name: 'site/logo.png', data: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3]) },
  { name: 'site/.env', data: 'SECRET=1' },
];

describe('process-upload', () => {
  it('pushes the cleaned project and khoster.json to a release branch and opens the PR', async () => {
    const t = await setup('STATIC', staticSite);
    await t.run('process-upload');

    const release = await t.release();
    expect(release.status).toBe('BUILDING');
    expect(release).toMatchObject({
      branch: `release/${t.slug}/site/1`,
      prNumber: 1,
      archiveKey: null,
    });
    expect(release.removedFiles).toEqual([{ path: '.env', files: 1 }]);
    expect(release.events.map((e) => e.toStatus)).toEqual(['VALIDATING', 'BUILDING']);
    expect(release.events[1]!.message).toContain('déclare ces valeurs dans les variables');
    expect(t.storage.objects.size).toBe(0);

    const files = t.builds.files(`release/${t.slug}/site/1`);
    expect([...files.keys()].sort()).toEqual([
      `${t.folder}/index.html`,
      `${t.folder}/khoster.json`,
      `${t.folder}/logo.png`,
    ]);
    expect(JSON.parse(files.get(`${t.folder}/khoster.json`)!)).toEqual({
      tenant: t.slug,
      app: 'site',
      type: 'static',
      release: 1,
      buildEnv: { VITE_API: 'https://api.example' },
    });
    // The binary goes as a blob, the text inline in the single createTree.
    expect(t.github.calls.filter((c) => c.method === 'git.createBlob')).toHaveLength(1);
    expect(t.github.calls.filter((c) => c.method === 'git.createTree')).toHaveLength(1);
    const pr = t.builds.pulls[0]!;
    expect(pr).toMatchObject({ title: `${t.slug}/site : release 1`, state: 'open' });
    expect(pr.body).toContain('https://khoster.example/apps/');
    expect(pr.body).toContain(`déposée par \`${t.slug}\``);
    expect(pr.body).not.toContain('Alice Doe'); // slugs only: no personal data in khoster-builds
  });

  it('ignores a khoster.json from the zip: the platform writes its own', async () => {
    const t = await setup('STATIC', [
      { name: 'index.html', data: 'x' },
      { name: 'khoster.json', data: '{"type":"nextjs","release":999}' },
    ]);
    await t.run('process-upload');
    const files = t.builds.files(`release/${t.slug}/site/1`);
    expect(JSON.parse(files.get(`${t.folder}/khoster.json`)!)).toMatchObject({
      type: 'static',
      release: 1,
    });
    expect((await t.release()).removedFiles).toEqual([{ path: 'khoster.json', files: 1 }]);
  });

  it('writes the React output directory, react-scripts → build by default', async () => {
    const t = await setup('REACT', [
      {
        name: 'package.json',
        data: JSON.stringify({ scripts: { build: 'x' }, dependencies: { 'react-scripts': '5' } }),
      },
      { name: 'package-lock.json', data: '{}' },
      { name: 'node_modules/a/i.js', data: 'x' },
    ]);
    await t.run('process-upload');
    const files = t.builds.files(`release/${t.slug}/site/1`);
    expect(JSON.parse(files.get(`${t.folder}/khoster.json`)!)).toMatchObject({
      type: 'react',
      outputDir: 'build',
    });
    expect([...files.keys()].some((p) => p.includes('node_modules'))).toBe(false);
  });

  it('replaces the folder entirely: files of the previous version are deleted in the PR', async () => {
    const t = await setup('STATIC', [{ name: 'index.html', data: 'v2' }]);
    t.builds.seedMain({
      [`${t.folder}/index.html`]: 'v1',
      [`${t.folder}/old.html`]: 'gone',
      [`tenants/other/app/index.html`]: 'untouched',
    });
    await t.run('process-upload');
    const files = t.builds.files(`release/${t.slug}/site/1`);
    expect(files.get(`${t.folder}/index.html`)).toBe('v2');
    expect(files.has(`${t.folder}/old.html`)).toBe(false);
    expect(files.get('tenants/other/app/index.html')).toBe('untouched');
  });

  it('can be replayed: no second PR, nothing done once BUILDING', async () => {
    const t = await setup('STATIC', staticSite);
    await t.run('process-upload');
    await t.run('process-upload');
    expect(t.builds.pulls).toHaveLength(1);
    expect((await t.release()).events).toHaveLength(2);
  });

  it('reuses the branch and the PR after a crash between the push and the transition', async () => {
    const t = await setup('STATIC', staticSite);
    await t.run('process-upload');
    // As if the transaction had not happened: back to VALIDATING, zip still there.
    const key = `${t.releaseId}.zip`;
    t.storage.objects.set(key, makeZip(staticSite));
    await prisma.release.update({
      where: { id: t.releaseId },
      data: { status: 'VALIDATING', archiveKey: key },
    });
    await t.run('process-upload');
    expect(t.builds.pulls).toHaveLength(1);
    expect((await t.release()).status).toBe('BUILDING');
  });

  it.each([
    [
      'zip-slip',
      [
        { name: 'index.html', data: 'x' },
        { name: '../evil.sh', data: 'x' },
      ],
      /chemin interdit/,
    ],
    [
      'symlink',
      [
        { name: 'index.html', data: 'x' },
        { name: 'l', data: '/etc/passwd', symlink: true },
      ],
      /lien symbolique/,
    ],
    ['wrong type', [{ name: 'readme.md', data: 'x' }], /index.html/],
  ] as [string, ZipEntry[], RegExp][])(
    'marks a %s zip INVALID without touching GitHub',
    async (_, zip, reason) => {
      const t = await setup('STATIC', zip);
      await t.run('process-upload');
      const release = await t.release();
      expect(release.status).toBe('INVALID');
      expect(release.failureReason).toMatch(reason);
      expect(release.archiveKey).toBeNull();
      expect(t.storage.objects.size).toBe(0);
      expect(t.github.calls).toEqual([]);
    },
  );

  it('refuses more binary files than one createBlob budget, without touching GitHub', async () => {
    const images = Array.from({ length: MAX_BINARY_FILES + 1 }, (_, i) => ({
      name: `img/${i}.png`,
      data: Buffer.from([0, i % 256]),
    }));
    const t = await setup('STATIC', [{ name: 'index.html', data: 'hi' }, ...images]);
    await t.run('process-upload');
    const release = await t.release();
    expect(release.status).toBe('INVALID');
    expect(release.failureReason).toMatch(/fichiers binaires/);
    expect(t.github.calls).toEqual([]);
  });

  it("refuses a release once its owner spent the hour's blob budget, and refunds it", async () => {
    const counters = new Map<string, number>();
    const t = await setup('STATIC', staticSite, { counters });
    counters.set(`ratelimit:blobs:user:${t.user.id}`, MAX_BINARY_FILES);
    await t.run('process-upload');
    const release = await t.release();
    expect(release.status).toBe('INVALID');
    expect(release.failureReason).toMatch(/cette heure-ci/);
    expect(t.github.calls).toEqual([]);
    expect(counters.get(`ratelimit:blobs:user:${t.user.id}`)).toBe(MAX_BINARY_FILES);
  });

  it('does nothing for a release cancelled before its turn', async () => {
    const t = await setup('STATIC', staticSite, { status: 'CANCELLED' });
    await t.run('process-upload');
    expect((await t.release()).status).toBe('CANCELLED');
    expect(t.github.calls).toEqual([]);
  });

  it('closes its own PR when the release is cancelled during the push', async () => {
    const t = await setup('STATIC', staticSite);
    const create = t.github.octokit.rest.pulls.create;
    t.github.octokit.rest.pulls.create = (async (p: Parameters<typeof create>[0]) => {
      await prisma.release.update({ where: { id: t.releaseId }, data: { status: 'CANCELLED' } });
      return create(p);
    }) as typeof create;
    await t.run('process-upload');
    expect(t.builds.pulls[0]).toMatchObject({
      state: 'closed',
      comments: ['Release annulée dans Khoster.'],
    });
    expect(t.builds.refs.has(`heads/release/${t.slug}/site/1`)).toBe(false);
    expect(await t.release()).toMatchObject({ status: 'CANCELLED', prNumber: 1 });
  });

  it('marks the release INVALID with a platform error on the last failed attempt', async () => {
    const t = await setup('STATIC', staticSite);
    t.github.octokit.rest.git.getRef = (async () => {
      throw Object.assign(new Error('Bad gateway'), { status: 502 });
    }) as unknown as typeof t.github.octokit.rest.git.getRef;
    await expect(t.run('process-upload', t.releaseId, 0)).rejects.toThrow('Bad gateway');
    expect((await t.release()).status).toBe('VALIDATING');
    await expect(t.run('process-upload', t.releaseId, 2)).rejects.toThrow('Bad gateway');
    const release = await t.release();
    expect(release.status).toBe('INVALID');
    expect(release.failureReason).toMatch(/erreur de la plateforme/);
  });
});

describe('record-build', () => {
  const digest = `sha256:${'a'.repeat(64)}`;
  async function built(artifact?: Buffer) {
    const t = await setup('STATIC', staticSite);
    await t.run('process-upload');
    if (artifact) t.github.artifacts.set(42, artifact);
    const record = (attemptsMade = 0) =>
      t.run('record-build', t.releaseId, attemptsMade, {
        runId: 42,
        runUrl: 'https://github.com/run/42',
      });
    return { ...t, record };
  }

  it('records the digest of the image and waits for approval', async () => {
    const t = await built(makeZip([{ name: 'digest.txt', data: `${digest}\n` }]));
    await t.record();
    const release = await t.release();
    expect(release).toMatchObject({
      status: 'AWAITING_APPROVAL',
      imageDigest: digest,
      imageRef: `ghcr.io/acme/khoster-apps/${t.slug}-site`,
      buildRunUrl: 'https://github.com/run/42',
    });
    await t.record(); // replay: nothing more
    expect((await t.release()).events).toHaveLength(3);
    expect(t.notified).toEqual([{ releaseId: t.releaseId, kind: 'awaitingApproval' }]);
  });

  it('refuses an artifact that is not a digest', async () => {
    const t = await built(makeZip([{ name: 'digest.txt', data: 'sha256:nope; rm -rf /' }]));
    await expect(t.record()).rejects.toThrow(/invalid digest/);
    expect((await t.release()).status).toBe('BUILDING');
  });

  it('fails the build when the artifact stays missing after the last attempt', async () => {
    const t = await built();
    await expect(t.record(0)).rejects.toThrow(/no digest artifact/);
    expect((await t.release()).status).toBe('BUILDING');
    await expect(t.record(2)).rejects.toThrow(/no digest artifact/);
    expect(await t.release()).toMatchObject({
      status: 'BUILD_FAILED',
      failureReason: expect.stringMatching(/illisible/),
    });
    expect(t.notified).toEqual([{ releaseId: t.releaseId, kind: 'buildFailed' }]);
  });
});

describe('close-release', () => {
  it('closes the PR of a cancelled release, deletes its branch and its zip', async () => {
    const t = await setup('STATIC', staticSite);
    await t.run('process-upload');
    await prisma.release.update({ where: { id: t.releaseId }, data: { status: 'CANCELLED' } });
    await t.run('close-release');
    await t.run('close-release'); // idempotent
    expect(t.builds.pulls[0]).toMatchObject({
      state: 'closed',
      comments: ['Release annulée dans Khoster.'],
    });
    expect(t.builds.refs.has(`heads/release/${t.slug}/site/1`)).toBe(false);
  });

  it('deletes the zip of a release cancelled before validation', async () => {
    const t = await setup('STATIC', staticSite, { status: 'CANCELLED' });
    await t.run('close-release');
    expect(t.storage.objects.size).toBe(0);
    expect((await t.release()).archiveKey).toBeNull();
  });

  it('closes the PR of a rejected release with the admin comment', async () => {
    const t = await setup('STATIC', staticSite);
    await t.run('process-upload');
    await prisma.release.update({
      where: { id: t.releaseId },
      data: { status: 'REJECTED', reviewComment: 'Page vide.' },
    });
    await t.run('close-release');
    expect(t.builds.pulls[0]).toMatchObject({
      state: 'closed',
      comments: ['Release refusée : Page vide.'],
    });
  });

  it('leaves a release that is not cancelled alone', async () => {
    const t = await setup('STATIC', staticSite);
    await t.run('process-upload');
    await t.run('close-release');
    expect(t.builds.pulls[0]!.state).toBe('open');
  });
});

describe('approve-release', () => {
  const digest = `sha256:${'b'.repeat(64)}`;
  const refreshed: string[] = [];
  const argocd = {
    refreshTenant: async (tenant: string) => void refreshed.push(tenant),
  } as unknown as ArgoCdService;

  /** A release pushed by process-upload, built, then approved by the admin. */
  async function approved() {
    const t = await setup('STATIC', staticSite);
    await t.run('process-upload');
    await prisma.release.update({
      where: { id: t.releaseId },
      data: {
        status: 'APPROVED',
        imageRef: `ghcr.io/acme/khoster-apps/${t.slug}-site`,
        imageDigest: digest,
      },
    });
    const gitops = new GitopsProcessor(prisma, t.github.asService(), argocd);
    const approve = () =>
      gitops.process({ id: '1', name: 'approve-release', data: { releaseId: t.releaseId } } as Job);
    const appCr = () => t.github.read(t.github.gitops, `tenants/${t.slug}/apps/site.yaml`);
    return { ...t, approve, appCr };
  }

  it('squash-merges the built commit, tags it, writes the App CR and moves to DEPLOYING', async () => {
    const t = await approved();
    const headSha = (await t.release()).headSha!;
    await t.approve();

    expect(t.github.calls.find((c) => c.method === 'pulls.merge')!.params).toMatchObject({
      pull_number: 1,
      merge_method: 'squash',
      sha: headSha,
    });
    const pr = t.builds.pulls[0]!;
    expect(pr).toMatchObject({ state: 'closed', merged: true });
    const tag = `${t.slug}-site-r1`;
    expect(t.builds.refs.get(`tags/${tag}`)).toBe(pr.merge_commit_sha);
    expect(t.builds.refs.has(`heads/release/${t.slug}/site/1`)).toBe(false);
    expect(t.builds.files('main').get(`${t.folder}/index.html`)).toBe('<h1>hi</h1>');

    expect(t.appCr()).toBe(`apiVersion: khoster.mdlmr.fr/v1alpha1
kind: App
metadata:
  name: site
  namespace: tenant-${t.slug}
spec:
  type: static
  image: "ghcr.io/acme/khoster-apps/${t.slug}-site@${digest}"
  release: 1
  hostname: "site-${t.slug}.example"
`);
    const release = await t.release();
    expect(release).toMatchObject({ status: 'DEPLOYING', gitTag: tag });
    expect(refreshed).toContain(t.slug);
    expect(release.events.at(-1)).toMatchObject({ fromStatus: 'APPROVED', toStatus: 'DEPLOYING' });
  });

  it('sync-app rewrites the CR of the deployed release with the variables as they are now', async () => {
    const t = await approved();
    const sync = () =>
      new GitopsProcessor(prisma, t.github.asService(), argocd).process({
        id: '2',
        name: 'sync-app',
        data: { appId: t.app.id },
      } as Job);
    await sync(); // APPROVED, not deployed yet: nothing to rewrite
    expect(t.appCr()).toBeUndefined();

    await t.approve();
    await prisma.app.update({
      where: { id: t.app.id },
      data: {
        type: 'NEXTJS',
        envVars: { create: [{ key: 'GREETING', scope: 'RUNTIME', value: 'salut' }] },
      },
    });
    await sync();
    const cr = t.appCr()!;
    expect(cr).toContain(`image: "ghcr.io/acme/khoster-apps/${t.slug}-site@${digest}"`);
    expect(cr).toContain('release: 1');
    expect(cr).toContain('    - name: GREETING\n      value: "salut"\n');
    const commits = t.github.calls.filter((c) => c.method === 'createOrUpdateFileContents');
    await sync(); // unchanged: no new commit
    expect(t.github.calls.filter((c) => c.method === 'createOrUpdateFileContents')).toHaveLength(
      commits.length,
    );
  });

  it('writes the runtime variables of a Next.js app in the CR, never its build variables', async () => {
    const t = await approved();
    await prisma.app.update({
      where: { id: t.app.id },
      data: {
        type: 'NEXTJS',
        envVars: { create: [{ key: 'API_URL', scope: 'RUNTIME', value: 'https://api.example' }] },
      },
    });
    await t.approve();
    const cr = t.appCr()!;
    expect(cr).toContain('  env:\n    - name: API_URL\n      value: "https://api.example"\n');
    expect(cr).not.toContain('VITE_API'); // the BUILD variable of setup()
  });

  it('mounts the secrets with secretsRef and never writes them in env', async () => {
    const t = await approved();
    await prisma.app.update({
      where: { id: t.app.id },
      data: {
        type: 'NEXTJS',
        envVars: {
          create: [
            { key: 'API_URL', scope: 'RUNTIME', value: 'https://api.example' },
            { key: 'DB_PASSWORD', scope: 'RUNTIME', isSecret: true, value: null },
          ],
        },
      },
    });
    await t.approve();
    const cr = t.appCr()!;
    expect(cr).toContain('  secretsRef: true\n');
    expect(cr).toContain('API_URL');
    expect(cr).not.toContain('DB_PASSWORD');
  });

  it('deploys a rollback with the image and tag of its source, without merging anything', async () => {
    const t = await approved();
    await t.approve();
    const source = await prisma.release.update({
      where: { id: t.releaseId },
      data: { status: 'SUPERSEDED' },
    });
    const rollback = await prisma.release.create({
      data: {
        appId: t.app.id,
        number: 2,
        status: 'APPROVED',
        createdBy: source.createdBy,
        rollbackOf: source.id,
        imageRef: source.imageRef,
        imageDigest: source.imageDigest,
        gitTag: source.gitTag,
      },
    });
    const merges = t.github.calls.filter((c) => c.method === 'pulls.merge').length;
    await new GitopsProcessor(prisma, t.github.asService(), argocd).process({
      id: '2',
      name: 'approve-release',
      data: { releaseId: rollback.id },
    } as Job);

    expect(t.github.calls.filter((c) => c.method === 'pulls.merge')).toHaveLength(merges);
    expect(t.appCr()).toContain(`@${digest}"\n  release: 2\n`);
    expect(await prisma.release.findUniqueOrThrow({ where: { id: rollback.id } })).toMatchObject({
      status: 'DEPLOYING',
      gitTag: `${t.slug}-site-r1`,
    });
  });

  it('removes the App CR of a deleted app, once', async () => {
    const t = await approved();
    await t.approve();
    const gitops = new GitopsProcessor(prisma, t.github.asService(), argocd);
    const deleteApp = () =>
      gitops.process({ id: '3', name: 'delete-app', data: { appId: t.app.id } } as Job);

    await deleteApp(); // not deleted yet: nothing happens
    expect(t.appCr()).toBeDefined();
    await prisma.app.update({ where: { id: t.app.id }, data: { deletedAt: new Date() } });
    await deleteApp();
    expect(t.appCr()).toBeUndefined();
    await deleteApp(); // replay
    expect(t.github.calls.filter((c) => c.method === 'deleteFile')).toHaveLength(1);
  });

  it('keeps the CR when a new app took the slug of the deleted one', async () => {
    const t = await approved();
    await t.approve();
    await prisma.app.update({ where: { id: t.app.id }, data: { deletedAt: new Date() } });
    await prisma.app.create({
      data: {
        ownerId: t.app.ownerId,
        slug: 'site',
        name: 'Site again',
        type: 'STATIC',
        hostname: `site-${t.slug}.example`,
      },
    });
    await new GitopsProcessor(prisma, t.github.asService(), argocd).process({
      id: '4',
      name: 'delete-app',
      data: { appId: t.app.id },
    } as Job);
    expect(t.appCr()).toBeDefined();
  });

  it('removes the tenant of a deleted account, then the account, keeping an anonymous audit', async () => {
    const t = await approved();
    await t.approve();
    const userId = t.app.ownerId;
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const gitops = new GitopsProcessor(prisma, t.github.asService(), argocd);
    const run = (name: string) => gitops.process({ id: name, name, data: { userId } } as Job);
    await run('create-tenant');
    const tenantFile = () => t.github.read(t.github.gitops, `tenants/${t.slug}/tenant.yaml`);
    expect(tenantFile()).toBeDefined();
    const own = await prisma.auditLog.create({
      data: { actorId: userId, action: 'release.created', ip: '203.0.113.7' },
    });
    const invite = await prisma.auditLog.create({
      data: { action: 'user.invited', metadata: { email: user.email.toUpperCase(), other: 1 } },
    });

    await run('delete-account'); // still active: kept
    expect(await prisma.user.findUnique({ where: { id: userId } })).not.toBeNull();

    await prisma.user.update({ where: { id: userId }, data: { status: 'DISABLED' } });
    await run('delete-account');
    expect(t.appCr()).toBeUndefined();
    expect(tenantFile()).toBeUndefined();
    expect(await prisma.user.findUnique({ where: { id: userId } })).toBeNull();
    expect(await prisma.auditLog.findUniqueOrThrow({ where: { id: own.id } })).toMatchObject({
      actorId: null,
      ip: null,
    });
    expect(
      (await prisma.auditLog.findUniqueOrThrow({ where: { id: invite.id } })).metadata,
    ).toEqual({
      other: 1,
    });
    await run('delete-account'); // replay
  });

  it('is replayed without a second merge, tag or commit', async () => {
    const t = await approved();
    await t.approve();
    // A replay after a crash between the GitOps commit and the transition.
    await prisma.release.update({ where: { id: t.releaseId }, data: { status: 'APPROVED' } });
    const writes = t.github.calls.length;
    await t.approve();
    const again = t.github.calls.slice(writes).map((c) => c.method);
    expect(again).not.toContain('pulls.merge');
    expect(again).not.toContain('createOrUpdateFileContents');
    expect((await t.release()).status).toBe('DEPLOYING');
  });

  it('goes on from a PR merged by hand at the built commit', async () => {
    const t = await approved();
    const headSha = (await t.release()).headSha!;
    await t.github.octokit.rest.pulls.merge({
      ...t.github.builds,
      pull_number: 1,
      merge_method: 'merge',
    });
    await t.approve();
    expect(t.github.calls.filter((c) => c.method === 'pulls.merge')).toHaveLength(1);
    expect(t.builds.refs.get(`tags/${t.slug}-site-r1`)).toBe(t.builds.pulls[0]!.merge_commit_sha);
    expect(t.builds.pulls[0]!.mergedHead).toBe(headSha);
    expect((await t.release()).status).toBe('DEPLOYING');
  });

  it('refuses a PR merged with commits pushed after the build', async () => {
    const t = await approved();
    await prisma.release.update({ where: { id: t.releaseId }, data: { headSha: 'not-built' } });
    await t.github.octokit.rest.pulls.merge({
      ...t.github.builds,
      pull_number: 1,
      merge_method: 'merge',
    });
    await expect(t.approve()).rejects.toThrow(/not at the built commit not-built/);
    expect(t.appCr()).toBeUndefined();
    expect((await t.release()).status).toBe('APPROVED');
  });

  it('refuses a tag already set on another commit', async () => {
    const t = await approved();
    t.builds.refs.set(`tags/${t.slug}-site-r1`, 'elsewhere');
    await expect(t.approve()).rejects.toThrow(/exists on elsewhere/);
    expect(t.appCr()).toBeUndefined();
  });

  it('does nothing for a release that is no longer approved', async () => {
    const t = await approved();
    await prisma.release.update({ where: { id: t.releaseId }, data: { status: 'CANCELLED' } });
    const before = t.github.calls.length;
    await t.approve();
    expect(t.github.calls.length).toBe(before);
  });
});
