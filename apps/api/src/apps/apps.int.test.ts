import { appSchema } from '@khoster/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { startTestApp } from '../../test/app';
import { hashPassword } from '../auth/password';
import { ClusterService } from '../cluster/cluster.service';

const PASSWORD = 'correct horse battery staple';
let t: Awaited<ReturnType<typeof startTestApp>>;
let passwordHash: string;
let seq = 0;

async function newUser(role: 'ADMIN' | 'USER' = 'USER') {
  const slug = `apper${++seq}`;
  const user = await t.prisma.user.create({
    data: { email: `${slug}@example.com`, slug, displayName: slug, role, passwordHash },
  });
  const res = await request(t.http)
    .post('/api/auth/login')
    .set('X-Forwarded-For', `198.51.100.${seq % 250}`)
    .send({ email: user.email, password: PASSWORD })
    .expect(200);
  return { user, auth: { Authorization: `Bearer ${res.body.accessToken as string}` } };
}

const createApp = (auth: Record<string, string>, body: Record<string, unknown>) =>
  request(t.http).post('/api/apps').set(auth).send(body);

beforeAll(async () => {
  t = await startTestApp();
  passwordHash = await hashPassword(PASSWORD);
}, 120_000);

afterAll(() => t?.stop());

describe('authorization on /api/apps/:id', () => {
  it('anonymous 401, another user 404, owner and admin allowed', async () => {
    const owner = await newUser();
    const other = await newUser();
    const admin = await newUser('ADMIN');
    const { body } = await createApp(owner.auth, { name: 'Site', slug: 'site', type: 'STATIC' });
    const path = `/api/apps/${body.id as string}`;

    for (const call of [
      () => request(t.http).get(path),
      () => request(t.http).patch(path).send({ name: 'x' }),
      () => request(t.http).delete(path),
    ]) {
      await call().expect(401);
      await call().set(other.auth).expect(404);
    }
    await request(t.http).get(path).set(owner.auth).expect(200);
    await request(t.http).get(path).set(admin.auth).expect(200);
    await request(t.http).patch(path).set(admin.auth).send({ name: 'Renamed' }).expect(200);
    await request(t.http).delete(path).set(owner.auth).expect(204);
    await request(t.http).get(path).set(owner.auth).expect(404);
  });

  it('removes the App CR of a deleted app and cancels its waiting release', async () => {
    const owner = await newUser();
    const { body } = await createApp(owner.auth, { name: 'Site', slug: 'site', type: 'STATIC' });
    const appId = body.id as string;
    const waiting = await t.prisma.release.create({
      data: { appId, number: 1, status: 'AWAITING_APPROVAL', createdBy: owner.user.id },
    });
    await request(t.http).delete(`/api/apps/${appId}`).set(owner.auth).expect(204);
    expect(t.deleteAppJobs).toContain(appId);
    const release = await t.prisma.release.findUniqueOrThrow({ where: { id: waiting.id } });
    expect(release.status).toBe('CANCELLED');
  });

  it('waits for a deployment under way before deleting', async () => {
    const owner = await newUser();
    const { body } = await createApp(owner.auth, { name: 'Site', slug: 'site', type: 'STATIC' });
    const appId = body.id as string;
    await t.prisma.release.create({
      data: { appId, number: 1, status: 'DEPLOYING', createdBy: owner.user.id },
    });
    const res = await request(t.http).delete(`/api/apps/${appId}`).set(owner.auth).expect(409);
    expect(res.body.error.code).toBe('RELEASE_IN_PROGRESS');
    expect(t.deleteAppJobs).not.toContain(appId);
    await request(t.http).get(`/api/apps/${appId}`).set(owner.auth).expect(200);
  });

  it('lists only the caller apps, anonymous gets 401', async () => {
    const alice = await newUser();
    const bob = await newUser();
    await createApp(alice.auth, { name: 'A', slug: 'alpha', type: 'STATIC' }).expect(201);
    await createApp(bob.auth, { name: 'B', slug: 'beta', type: 'STATIC' }).expect(201);
    await request(t.http).get('/api/apps').expect(401);
    const res = await request(t.http).get('/api/apps').set(alice.auth).expect(200);
    expect(res.body.map((a: { slug: string }) => a.slug)).toEqual(['alpha']);
  });
});

describe('creation', () => {
  it('derives the hostname, stores build variables and audits', async () => {
    const { user, auth } = await newUser();
    const res = await createApp(auth, {
      name: 'Portfolio',
      slug: 'my-portfolio',
      type: 'REACT',
      outputDir: 'build',
      buildEnv: { VITE_API_URL: 'https://example.com' },
    }).expect(201);
    const app = appSchema.parse(res.body);
    expect(app).toMatchObject({
      hostname: `my-portfolio-${user.slug}.mdlmr.fr`,
      url: `https://my-portfolio-${user.slug}.mdlmr.fr`,
      outputDir: 'build',
      buildEnv: { VITE_API_URL: 'https://example.com' },
      owner: { id: user.id, slug: user.slug },
    });
    const audit = await t.prisma.auditLog.findFirst({ where: { targetId: app.id } });
    expect(audit).toMatchObject({ action: 'app.created', actorId: user.id });
  });

  it.each([
    [{ name: 'x', slug: 'Bad', type: 'STATIC' }, 'slug'],
    [{ name: 'x', slug: 'www', type: 'STATIC' }, 'slug'],
    [{ name: 'x', slug: 'a--b', type: 'STATIC' }, 'slug'],
    [{ name: 'x', slug: 'site', type: 'STATIC', outputDir: 'dist' }, 'outputDir'],
    [{ name: 'x', slug: 'site', type: 'REACT', outputDir: '../etc' }, 'outputDir'],
    [{ name: 'x', slug: 'site', type: 'STATIC', buildEnv: { 'bad-key': '1' } }, 'buildEnv'],
    [{ name: '', slug: 'site', type: 'STATIC' }, 'name'],
    [{ name: 'x', slug: 'site', type: 'REACT', runtimeEnv: { API_KEY: '1' } }, 'runtimeEnv'],
    [{ name: 'x', slug: 'site', type: 'NEXTJS', runtimeEnv: { 'bad-key': '1' } }, 'runtimeEnv'],
    [{ name: 'x', slug: 'site', type: 'NEXTJS', runtimeEnv: { HOME: '/root' } }, 'runtimeEnv'],
  ])('rejects %j (%s)', async (body, field) => {
    const { auth } = await newUser();
    const res = await createApp(auth, body).expect(400);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
    expect(res.body.error.details.map((d: { path: string }) => d.path.split('.')[0])).toContain(
      field,
    );
  });

  it('stores runtime variables of a Next.js app apart from its build variables', async () => {
    const { auth } = await newUser();
    const res = await createApp(auth, {
      name: 'Blog',
      slug: 'blog',
      type: 'NEXTJS',
      buildEnv: { NEXT_PUBLIC_TITLE: 'Blog' },
      runtimeEnv: { API_URL: 'https://api.example' },
    }).expect(201);
    expect(appSchema.parse(res.body)).toMatchObject({
      buildEnv: { NEXT_PUBLIC_TITLE: 'Blog' },
      runtimeEnv: { API_URL: 'https://api.example' },
    });
  });

  it('refuses a slug the user already has, accepts it again after deletion', async () => {
    const { auth } = await newUser();
    const first = await createApp(auth, { name: 'A', slug: 'dup', type: 'STATIC' }).expect(201);
    const res = await createApp(auth, { name: 'B', slug: 'dup', type: 'NEXTJS' }).expect(409);
    expect(res.body.error.code).toBe('APP_SLUG_TAKEN');
    await request(t.http)
      .delete(`/api/apps/${first.body.id as string}`)
      .set(auth)
      .expect(204);
    await createApp(auth, { name: 'B', slug: 'dup', type: 'NEXTJS' }).expect(201);
  });

  it('refuses the 5th app, even when requests race', async () => {
    const { auth } = await newUser();
    const results = await Promise.all(
      [1, 2, 3, 4, 5, 6].map((n) =>
        createApp(auth, { name: `A${n}`, slug: `app${n}`, type: 'STATIC' }),
      ),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(4);
    const refused = results.filter((r) => r.status !== 201);
    expect(refused.map((r) => r.body.error.code)).toEqual([
      'APP_LIMIT_REACHED',
      'APP_LIMIT_REACHED',
    ]);
  });

  it('follows the max apps of the user quota', async () => {
    const { user, auth } = await newUser();
    await t.prisma.user.update({ where: { id: user.id }, data: { quotaMaxApps: 1 } });
    await createApp(auth, { name: 'A', slug: 'one', type: 'STATIC' }).expect(201);
    const res = await createApp(auth, { name: 'B', slug: 'two', type: 'STATIC' }).expect(409);
    expect(res.body.error.message).toBe('1 apps per user at most');
  });

  it('refuses a hostname already served by a cluster Ingress, and fails closed', async () => {
    const { user, auth } = await newUser();
    const cluster = t.app.get(ClusterService);
    const spy = vi
      .spyOn(cluster, 'ingressHosts')
      .mockResolvedValueOnce(new Set([`grafana-${user.slug}.mdlmr.fr`]))
      .mockRejectedValueOnce(new Error('API server down'));

    const taken = await createApp(auth, { name: 'G', slug: 'grafana', type: 'STATIC' }).expect(409);
    expect(taken.body.error.code).toBe('HOSTNAME_TAKEN');
    await createApp(auth, { name: 'G', slug: 'other', type: 'STATIC' }).expect(503);
    spy.mockRestore();
  });
});

describe('update', () => {
  it('renames, replaces build variables, keeps slug and type', async () => {
    const { auth } = await newUser();
    const { body } = await createApp(auth, {
      name: 'A',
      slug: 'upd',
      type: 'REACT',
      buildEnv: { OLD: '1', KEEP: '2' },
    });
    const res = await request(t.http)
      .patch(`/api/apps/${body.id as string}`)
      .set(auth)
      .send({ name: 'Renamed', outputDir: 'out', buildEnv: { KEEP: '3' }, slug: 'ignored' })
      .expect(200);
    expect(res.body).toMatchObject({
      name: 'Renamed',
      slug: 'upd',
      outputDir: 'out',
      buildEnv: { KEEP: '3' },
    });
  });

  it('replaces runtime variables without touching build variables', async () => {
    const { auth } = await newUser();
    const { body } = await createApp(auth, {
      name: 'A',
      slug: 'next',
      type: 'NEXTJS',
      buildEnv: { NEXT_PUBLIC_A: '1' },
      runtimeEnv: { OLD: '1' },
    });
    const res = await request(t.http)
      .patch(`/api/apps/${body.id as string}`)
      .set(auth)
      .send({ runtimeEnv: { NEW: '2' } })
      .expect(200);
    expect(res.body).toMatchObject({ buildEnv: { NEXT_PUBLIC_A: '1' }, runtimeEnv: { NEW: '2' } });
    expect(res.body.runtimeEnv).not.toHaveProperty('OLD');
  });

  it('refuses runtime variables on an app without a server', async () => {
    const { auth } = await newUser();
    const { body } = await createApp(auth, { name: 'A', slug: 'rt', type: 'REACT' });
    const res = await request(t.http)
      .patch(`/api/apps/${body.id as string}`)
      .set(auth)
      .send({ runtimeEnv: { API_KEY: '1' } })
      .expect(400);
    expect(res.body.error.code).toBe('RUNTIME_ENV_NEXTJS_ONLY');
  });

  it('refuses outputDir on a non-React app', async () => {
    const { auth } = await newUser();
    const { body } = await createApp(auth, { name: 'A', slug: 'stat', type: 'STATIC' });
    const res = await request(t.http)
      .patch(`/api/apps/${body.id as string}`)
      .set(auth)
      .send({ outputDir: 'dist' })
      .expect(400);
    expect(res.body.error.code).toBe('OUTPUT_DIR_REACT_ONLY');
  });
});
