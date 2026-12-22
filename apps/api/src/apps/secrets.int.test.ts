import { appSchema } from '@khoster/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestApp } from '../../test/app';
import { hashPassword } from '../auth/password';

let t: Awaited<ReturnType<typeof startTestApp>>;
let passwordHash: string;
let seq = 0;
const PASSWORD = 'correct horse battery staple';
type Auth = Record<string, string>;

async function newUser(role: 'ADMIN' | 'USER' = 'USER') {
  const slug = `secret${++seq}`;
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

async function nextApp(type = 'NEXTJS') {
  const owner = await newUser();
  const res = await request(t.http)
    .post('/api/apps')
    .set(owner.auth)
    .send({
      name: 'Site',
      slug: 'site',
      type,
      runtimeEnv: type === 'NEXTJS' ? { API_URL: 'x' } : {},
    })
    .expect(201);
  return { owner, id: res.body.id as string, path: `/api/apps/${res.body.id as string}` };
}

const put = (path: string, key: string, auth: Auth, value = 's3cr3t') =>
  request(t.http).put(`${path}/secrets/${key}`).set(auth).send({ value });

beforeAll(async () => {
  t = await startTestApp();
  passwordHash = await hashPassword(PASSWORD);
}, 120_000);
afterAll(() => t?.stop());

describe('secret variables', () => {
  it('writes the value to Infisical and keeps only the name', async () => {
    const { owner, id, path } = await nextApp();
    const res = await put(path, 'DB_PASSWORD', owner.auth).expect(200);
    const app = appSchema.parse(res.body);
    expect(app.secretKeys).toEqual(['DB_PASSWORD']);
    expect(app.runtimeEnv).toEqual({ API_URL: 'x' });
    expect(JSON.stringify(res.body)).not.toContain('s3cr3t');
    expect(t.infisical.secrets.get(`/${owner.user.slug}/site/DB_PASSWORD`)).toBe('s3cr3t');
    const row = await t.prisma.envVar.findFirstOrThrow({
      where: { appId: id, key: 'DB_PASSWORD' },
    });
    expect(row).toMatchObject({ scope: 'RUNTIME', isSecret: true, value: null });
    const audit = await t.prisma.auditLog.findFirstOrThrow({
      where: { action: 'app.secret_set', targetId: id },
    });
    expect(JSON.stringify(audit.metadata)).not.toContain('s3cr3t');

    await put(path, 'DB_PASSWORD', owner.auth, 'n3w').expect(200); // replace
    expect(t.infisical.secrets.get(`/${owner.user.slug}/site/DB_PASSWORD`)).toBe('n3w');

    const del = await request(t.http).delete(`${path}/secrets/DB_PASSWORD`).set(owner.auth);
    expect(del.status).toBe(200);
    expect(del.body.secretKeys).toEqual([]);
    expect(t.infisical.secrets.has(`/${owner.user.slug}/site/DB_PASSWORD`)).toBe(false);
  });

  it('keeps the secrets when the runtime variables are replaced, and refuses a clash of names', async () => {
    const { owner, path } = await nextApp();
    await put(path, 'TOKEN', owner.auth).expect(200);
    const res = await request(t.http)
      .patch(path)
      .set(owner.auth)
      .send({ runtimeEnv: { OTHER: 'y' } })
      .expect(200);
    expect(res.body).toMatchObject({ runtimeEnv: { OTHER: 'y' }, secretKeys: ['TOKEN'] });

    const clash = await request(t.http)
      .patch(path)
      .set(owner.auth)
      .send({ runtimeEnv: { TOKEN: 'plain' } })
      .expect(409);
    expect(clash.body.error.code).toBe('ENV_KEY_TAKEN');
    expect((await put(path, 'OTHER', owner.auth).expect(409)).body.error.code).toBe(
      'ENV_KEY_TAKEN',
    );
  });

  it('refuses reserved or invalid names, empty values and non Next.js apps', async () => {
    const { owner, path } = await nextApp();
    await put(path, 'PATH', owner.auth).expect(400);
    await put(path, 'lower', owner.auth).expect(400);
    await put(path, 'EMPTY', owner.auth, '').expect(400);
    const statik = await nextApp('STATIC');
    const res = await put(statik.path, 'TOKEN', statik.owner.auth).expect(400);
    expect(res.body.error.code).toBe('RUNTIME_ENV_NEXTJS_ONLY');
  });

  it('is the owner or admin only', async () => {
    const { owner, path } = await nextApp();
    const other = await newUser();
    const admin = await newUser('ADMIN');
    await request(t.http).put(`${path}/secrets/TOKEN`).send({ value: 'v' }).expect(401);
    await put(path, 'TOKEN', other.auth).expect(404);
    await put(path, 'TOKEN', admin.auth).expect(200);
    await request(t.http).delete(`${path}/secrets/TOKEN`).set(other.auth).expect(404);
    await request(t.http).delete(`${path}/secrets/MISSING`).set(owner.auth).expect(404);
  });

  it('answers 503 without saving the name when Infisical fails', async () => {
    const { owner, id, path } = await nextApp();
    t.infisical.failing = true;
    try {
      await put(path, 'TOKEN', owner.auth).expect(503);
    } finally {
      t.infisical.failing = false;
    }
    expect(await t.prisma.envVar.count({ where: { appId: id, key: 'TOKEN' } })).toBe(0);
  });

  it('deletes the Infisical folder with the app', async () => {
    const { owner, path } = await nextApp();
    await put(path, 'TOKEN', owner.auth).expect(200);
    await request(t.http).delete(path).set(owner.auth).expect(204);
    expect(t.infisical.deletedApps).toContain(`/${owner.user.slug}/site`);
  });
});

describe('runtime variables', () => {
  const putVar = (path: string, key: string, auth: Auth, value = 'v1') =>
    request(t.http).put(`${path}/variables/${key}`).set(auth).send({ value });
  const syncJobs = (appId: string) => t.syncAppJobs.filter((id) => id === appId).length;

  it('sets, replaces and deletes one variable, and syncs the running site each time', async () => {
    const { owner, id, path } = await nextApp();
    const res = await putVar(path, 'GREETING', owner.auth, 'bonjour').expect(200);
    expect(appSchema.parse(res.body).runtimeEnv).toEqual({ API_URL: 'x', GREETING: 'bonjour' });
    await putVar(path, 'GREETING', owner.auth, 'salut').expect(200);
    const del = await request(t.http).delete(`${path}/variables/API_URL`).set(owner.auth);
    expect(del.status).toBe(200);
    expect(del.body.runtimeEnv).toEqual({ GREETING: 'salut' });
    expect(syncJobs(id)).toBe(3);
    const audit = await t.prisma.auditLog.findMany({
      where: { targetId: id, action: { startsWith: 'app.variable_' } },
    });
    expect(audit.map((a) => a.action).sort()).toEqual([
      'app.variable_deleted',
      'app.variable_set',
      'app.variable_set',
    ]);
  });

  it('refuses the name of a secret, reserved names and non Next.js apps', async () => {
    const { owner, path } = await nextApp();
    await put(path, 'TOKEN', owner.auth).expect(200);
    expect((await putVar(path, 'TOKEN', owner.auth).expect(409)).body.error.code).toBe(
      'ENV_KEY_TAKEN',
    );
    await putVar(path, 'PATH', owner.auth).expect(400);
    await request(t.http).delete(`${path}/variables/TOKEN`).set(owner.auth).expect(404);
    const statik = await nextApp('STATIC');
    await putVar(statik.path, 'X', statik.owner.auth).expect(400);
  });

  it('is the owner or admin only', async () => {
    const { path } = await nextApp();
    const other = await newUser();
    const admin = await newUser('ADMIN');
    await request(t.http).put(`${path}/variables/X`).send({ value: 'v' }).expect(401);
    await putVar(path, 'X', other.auth).expect(404);
    await putVar(path, 'X', admin.auth).expect(200);
    await request(t.http).delete(`${path}/variables/X`).set(other.auth).expect(404);
  });
});

describe('GET /api/apps/:id/logs', () => {
  it('is the owner or admin only, and validates the window', async () => {
    const { owner, path } = await nextApp('STATIC');
    const other = await newUser();
    await request(t.http).get(`${path}/logs`).expect(401);
    await request(t.http).get(`${path}/logs`).set(other.auth).expect(404);
    await request(t.http).get(`${path}/logs?since=2y`).set(owner.auth).expect(400);
    // No Loki in the tests: the owner reaches the service, which answers 503.
    await request(t.http).get(`${path}/logs`).set(owner.auth).expect(503);
  });
});

describe('GET /api/apps/:id/activity', () => {
  it('is the owner or admin only, and validates the window', async () => {
    const { owner, path } = await nextApp('STATIC');
    const other = await newUser();
    await request(t.http).get(`${path}/activity`).expect(401);
    await request(t.http).get(`${path}/activity`).set(other.auth).expect(404);
    await request(t.http).get(`${path}/activity?since=1y`).set(owner.auth).expect(400);
    // No Prometheus in the tests: the owner reaches the service, which answers 503.
    await request(t.http).get(`${path}/activity`).set(owner.auth).expect(503);
  });
});
