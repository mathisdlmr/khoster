import { activeSessionSchema } from '@khoster/contracts';
import { getQueueToken } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestApp } from '../../test/app';
import { hashPassword } from '../auth/password';
import { RELEASES_QUEUE } from '../releases/releases.queue';

let t: Awaited<ReturnType<typeof startTestApp>>;
let passwordHash: string;
let seq = 0;
const PASSWORD = 'correct horse battery staple';
type Auth = Record<string, string>;

async function newUser(role: 'ADMIN' | 'USER' = 'USER') {
  const slug = `account${++seq}`;
  return t.prisma.user.create({
    data: { email: `${slug}@example.com`, slug, displayName: slug, role, passwordHash },
  });
}

/** One signed-in device: its access token and its refresh cookie. */
async function signIn(email: string, userAgent = 'Firefox') {
  const res = await request(t.http)
    .post('/api/auth/login')
    .set('X-Forwarded-For', `198.51.100.${++seq % 250}`)
    .set('User-Agent', userAgent)
    .send({ email, password: PASSWORD })
    .expect(200);
  const cookie = ([] as string[])
    .concat(res.headers['set-cookie'] ?? [])
    .find((c) => c.startsWith('__Host-khoster_rt='))!
    .split(';')[0]!;
  return { auth: { Authorization: `Bearer ${res.body.accessToken as string}` } as Auth, cookie };
}

beforeAll(async () => {
  t = await startTestApp();
  passwordHash = await hashPassword(PASSWORD);
}, 120_000);
afterAll(() => t?.stop());

describe('active sessions', () => {
  it('lists the devices of the user, marks the current one, and signs one out', async () => {
    const user = await newUser();
    const laptop = await signIn(user.email, 'Firefox');
    const phone = await signIn(user.email, 'Safari');
    const other = await signIn((await newUser()).email);

    const res = await request(t.http)
      .get('/api/auth/sessions')
      .set(laptop.auth)
      .set('Cookie', laptop.cookie)
      .expect(200);
    const sessions = res.body.map((s: unknown) => activeSessionSchema.parse(s));
    expect(sessions).toHaveLength(2);
    const mine = sessions.find((s: { current: boolean }) => s.current)!;
    expect(mine.userAgent).toBe('Firefox');
    const phoneSession = sessions.find((s: { current: boolean }) => !s.current)!;

    // Another user cannot see nor revoke it.
    await request(t.http)
      .delete(`/api/auth/sessions/${phoneSession.id}`)
      .set(other.auth)
      .expect(404);
    await request(t.http)
      .delete(`/api/auth/sessions/${phoneSession.id}`)
      .set(laptop.auth)
      .expect(204);
    await request(t.http).post('/api/auth/refresh').set('Cookie', phone.cookie).expect(401);
    await request(t.http).post('/api/auth/refresh').set('Cookie', laptop.cookie).expect(200);
    await request(t.http).get('/api/auth/sessions').expect(401);
  });
});

describe('a disabled account', () => {
  it('keeps reading with its access token but can no longer write', async () => {
    const user = await newUser();
    const { auth } = await signIn(user.email);
    await t.prisma.user.update({ where: { id: user.id }, data: { status: 'DISABLED' } });
    await request(t.http).get('/api/apps').set(auth).expect(200);
    const res = await request(t.http)
      .post('/api/apps')
      .set(auth)
      .send({ name: 'Site', slug: 'site', type: 'STATIC' })
      .expect(401);
    expect(res.body.error.code).toBe('ACCOUNT_DISABLED');
  });

  it('cannot be framed by a tenant site', async () => {
    const res = await request(t.http).get('/api/health').expect(200);
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['content-security-policy']).toBe("frame-ancestors 'none'");
  });
});

describe('GET /api/users/:id/apps', () => {
  it("lists a user's apps for the admin only", async () => {
    const owner = await newUser();
    const { auth } = await signIn(owner.email);
    await request(t.http)
      .post('/api/apps')
      .set(auth)
      .send({ name: 'Blog', slug: 'blog', type: 'STATIC' })
      .expect(201);
    const admin = await newUser('ADMIN');
    const adminAuth = (await signIn(admin.email)).auth;
    const path = `/api/users/${owner.id}/apps`;
    await request(t.http).get(path).expect(401);
    await request(t.http).get(path).set(auth).expect(403);
    const res = await request(t.http).get(path).set(adminAuth).expect(200);
    expect(res.body.map((a: { slug: string }) => a.slug)).toEqual(['blog']);
  });
});

describe('quotas', () => {
  const quota = {
    maxApps: 6,
    requestsCpuMillis: 400,
    requestsMemoryMi: 1024,
    limitsMemoryMi: 2048,
  };

  it('lets the admin read and set a quota, which rewrites the tenant', async () => {
    const owner = await newUser();
    const { auth } = await signIn(owner.email);
    const admin = await newUser('ADMIN');
    const adminAuth = (await signIn(admin.email)).auth;
    const path = `/api/users/${owner.id}/quota`;

    // No Prometheus in the tests: the quota and the app count only.
    const mine = await request(t.http).get('/api/quota').set(auth).expect(200);
    expect(mine.body).toEqual({
      quota: { maxApps: 4, requestsCpuMillis: 250, requestsMemoryMi: 640, limitsMemoryMi: 1280 },
      apps: 0,
      used: null,
      usage: null,
    });
    await request(t.http).get(path).set(auth).expect(403);
    await request(t.http).put(path).set(auth).send(quota).expect(403);
    await request(t.http).get('/api/quota').expect(401);

    const before = t.tenantJobs.length;
    const res = await request(t.http).put(path).set(adminAuth).send(quota).expect(200);
    expect(res.body.quota).toEqual(quota);
    expect(t.tenantJobs.slice(before)).toEqual([owner.id]);
    expect((await request(t.http).get(path).set(adminAuth).expect(200)).body.quota).toEqual(quota);
    const audit = await t.prisma.auditLog.findFirstOrThrow({
      where: { action: 'user.quota_updated', targetId: owner.id },
    });
    expect(audit.metadata).toEqual(quota);
  });

  it('refuses a quota that cannot hold its apps, and an unknown user', async () => {
    const owner = await newUser();
    const admin = await newUser('ADMIN');
    const adminAuth = (await signIn(admin.email)).auth;
    const res = await request(t.http)
      .put(`/api/users/${owner.id}/quota`)
      .set(adminAuth)
      .send({ ...quota, requestsCpuMillis: 300 }) // 7 pods × 50m = 350m
      .expect(400);
    expect(JSON.stringify(res.body.error.details)).toContain('350 mCPU');
    await request(t.http)
      .put('/api/users/01a29480-0000-7000-8000-00000000dead/quota')
      .set(adminAuth)
      .send(quota)
      .expect(404);
  });
});

describe('DELETE /api/users/:id', () => {
  it('disables the account, cancels its releases, hides its apps and queues the deletion', async () => {
    const admin = await signIn((await newUser('ADMIN')).email);
    const user = await newUser();
    const device = await signIn(user.email);
    const app = await t.prisma.app.create({
      data: {
        ownerId: user.id,
        slug: 'site',
        name: 'Site',
        type: 'STATIC',
        hostname: `site-${user.slug}.example`,
      },
    });
    const waiting = await t.prisma.release.create({
      data: { appId: app.id, number: 1, status: 'AWAITING_APPROVAL', createdBy: user.id },
    });

    await request(t.http).delete(`/api/users/${user.id}`).set(device.auth).expect(403);
    await request(t.http).delete(`/api/users/${user.id}`).set(admin.auth).expect(204);

    expect(await t.prisma.user.findUniqueOrThrow({ where: { id: user.id } })).toMatchObject({
      status: 'DISABLED',
    });
    expect(
      (await t.prisma.app.findUniqueOrThrow({ where: { id: app.id } })).deletedAt,
    ).not.toBeNull();
    expect((await t.prisma.release.findUniqueOrThrow({ where: { id: waiting.id } })).status).toBe(
      'CANCELLED',
    );
    expect(t.deleteAccountJobs).toContain(user.id);
    expect(t.infisical.deletedUsers).toContain(user.slug);
    const queue = t.app.get<Queue>(getQueueToken(RELEASES_QUEUE));
    expect(await queue.getJob(`close-release-${waiting.id}`)).toBeDefined();
    await request(t.http).post('/api/auth/refresh').set('Cookie', device.cookie).expect(401);
  });

  it('refuses the own account, an admin account, and an account deploying a release', async () => {
    const adminUser = await newUser('ADMIN');
    const admin = await signIn(adminUser.email);
    const res = await request(t.http)
      .delete(`/api/users/${adminUser.id}`)
      .set(admin.auth)
      .expect(400);
    expect(res.body.error.code).toBe('CANNOT_CHANGE_SELF');
    const otherAdmin = await newUser('ADMIN');
    const res2 = await request(t.http)
      .delete(`/api/users/${otherAdmin.id}`)
      .set(admin.auth)
      .expect(409);
    expect(res2.body.error.code).toBe('CANNOT_DELETE_ADMIN');

    const user = await newUser();
    const app = await t.prisma.app.create({
      data: {
        ownerId: user.id,
        slug: 'site',
        name: 'Site',
        type: 'STATIC',
        hostname: `site-${user.slug}.example`,
      },
    });
    await t.prisma.release.create({
      data: { appId: app.id, number: 1, status: 'DEPLOYING', createdBy: user.id },
    });
    const res3 = await request(t.http).delete(`/api/users/${user.id}`).set(admin.auth).expect(409);
    expect(res3.body.error.code).toBe('RELEASE_IN_PROGRESS');
    expect((await t.prisma.user.findUniqueOrThrow({ where: { id: user.id } })).status).toBe(
      'ACTIVE',
    );
  });
});
