import { appSchema, releaseDetailsSchema, releaseSchema, UPLOAD_LIMITS } from '@khoster/contracts';
import { getQueueToken } from '@nestjs/bullmq';
import { hashPassword } from '../auth/password';
import type { Queue } from 'bullmq';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestApp } from '../../test/app';
import { makeZip } from '../../test/zip';
import type { Redis } from 'ioredis';
import { REDIS } from '../redis';
import { RELEASES_QUEUE } from './releases.queue';

let t: Awaited<ReturnType<typeof startTestApp>>;
let queue: Queue;
let passwordHash: string;
let seq = 0;
const PASSWORD = 'correct horse battery staple';
const zip = makeZip([{ name: 'index.html', data: '<h1>hi</h1>' }]);

async function newUser(role: 'ADMIN' | 'USER' = 'USER') {
  const slug = `releaser${++seq}`;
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

async function newApp(auth: Record<string, string>) {
  const res = await request(t.http)
    .post('/api/apps')
    .set(auth)
    .send({ name: 'Site', slug: 'site', type: 'STATIC' })
    .expect(201);
  return res.body.id as string;
}

const upload = (appId: string, auth: Record<string, string>, body: Buffer = zip) =>
  request(t.http).post(`/api/apps/${appId}/releases`).set(auth).attach('file', body, 'site.zip');

beforeAll(async () => {
  t = await startTestApp();
  queue = t.app.get(getQueueToken(RELEASES_QUEUE));
  passwordHash = await hashPassword(PASSWORD);
}, 120_000);
afterAll(() => t?.stop());

describe('authorization', () => {
  it('lets the owner and an admin in, answers 404 to another user and 401 to anyone', async () => {
    const owner = await newUser();
    const other = await newUser();
    const admin = await newUser('ADMIN');
    const appId = await newApp(owner.auth);
    const releaseId = (await upload(appId, owner.auth).expect(202)).body.id as string;

    const calls = [
      (auth: Record<string, string>) =>
        request(t.http).get(`/api/apps/${appId}/releases`).set(auth),
      (auth: Record<string, string>) => request(t.http).get(`/api/releases/${releaseId}`).set(auth),
      (auth: Record<string, string>) => upload(appId, auth),
    ];
    for (const call of calls) {
      await call({}).expect(401);
      await call(other.auth).expect(404);
      await call(admin.auth).expect((res) => expect(res.status).toBeLessThan(300));
      await call(owner.auth).expect((res) => expect(res.status).toBeLessThan(300));
    }
    const latest = (await request(t.http).get(`/api/apps/${appId}/releases`).set(owner.auth))
      .body[0].id;
    const cancel = (auth: Record<string, string>) =>
      request(t.http)
        .post(`/api/releases/${latest as string}/cancel`)
        .set(auth);
    await cancel({}).expect(401);
    await cancel(other.auth).expect(404);
    await cancel(admin.auth).expect(200);
  });
});

describe('upload', () => {
  it('refuses a user past 20 uploads in the hour, before reading the zip', async () => {
    const { user, auth } = await newUser();
    const appId = await newApp(auth);
    await t.app.get<Redis>(REDIS).set(`ratelimit:upload:user:${user.id}`, 20);
    await upload(appId, auth).expect(429);
    expect(await t.prisma.release.count({ where: { appId } })).toBe(0);
  });

  it('stores the zip, records the release UPLOADED and queues process-upload', async () => {
    const { user, auth } = await newUser();
    const appId = await newApp(auth);
    const res = await upload(appId, auth).expect(202);
    const release = releaseSchema.parse(res.body);
    expect(release).toMatchObject({
      appId,
      number: 1,
      status: 'UPLOADED',
      archiveSize: zip.length,
    });
    expect(t.storage.objects.get(`${release.id}.zip`)).toEqual(zip);
    expect(await queue.getJob(`process-upload-${release.id}`)).toBeDefined();
    const audit = await t.prisma.auditLog.findFirst({ where: { targetId: release.id } });
    expect(audit).toMatchObject({ actorId: user.id, action: 'release.created' });

    const details = releaseDetailsSchema.parse(
      (await request(t.http).get(`/api/releases/${release.id}`).set(auth).expect(200)).body,
    );
    expect(details.events).toMatchObject([{ fromStatus: null, toStatus: 'UPLOADED' }]);
    const app = appSchema.parse(
      (await request(t.http).get(`/api/apps/${appId}`).set(auth).expect(200)).body,
    );
    expect(app.latestRelease).toMatchObject({ id: release.id, number: 1, status: 'UPLOADED' });
  });

  it('cancels the open release of the app and queues the closing of its PR', async () => {
    const { auth } = await newUser();
    const appId = await newApp(auth);
    const first = (await upload(appId, auth).expect(202)).body.id as string;
    const second = (await upload(appId, auth).expect(202)).body;
    expect(second.number).toBe(2);
    const old = await t.prisma.release.findUniqueOrThrow({
      where: { id: first },
      include: { events: true },
    });
    expect(old.status).toBe('CANCELLED');
    expect(old.events.at(-1)!.message).toBe('Remplacée par la release 2.');
    expect(await queue.getJob(`close-release-${first}`)).toBeDefined();
  });

  it('refuses an upload while a release is being deployed, and keeps nothing', async () => {
    const { auth } = await newUser();
    const appId = await newApp(auth);
    const first = (await upload(appId, auth).expect(202)).body.id as string;
    await t.prisma.release.update({
      where: { id: first },
      data: { status: 'DEPLOYING', archiveKey: null },
    });
    t.storage.objects.clear();
    const res = await upload(appId, auth).expect(409);
    expect(res.body.error.code).toBe('RELEASE_IN_PROGRESS');
    expect(t.storage.objects.size).toBe(0);
  });

  it('refuses a request without the file, or not multipart', async () => {
    const { auth } = await newUser();
    const appId = await newApp(auth);
    const path = `/api/apps/${appId}/releases`;
    for (const req of [
      request(t.http).post(path).set(auth).field('other', 'x'),
      request(t.http).post(path).set(auth).attach('wrong', zip, 'site.zip'),
      request(t.http).post(path).set(auth).send({ file: 'x' }),
      upload(appId, auth, Buffer.alloc(0)),
    ]) {
      const res = await req.expect(400);
      expect(res.body.error.code).toBe('UPLOAD_MISSING');
    }
    expect(await t.prisma.release.count({ where: { appId } })).toBe(0);
  });

  it('refuses a zip over the limit and deletes what was stored', async () => {
    const { auth } = await newUser();
    const appId = await newApp(auth);
    // Just over the limit: passes the Content-Length check, stopped by the stream limit.
    const res = await upload(appId, auth, Buffer.alloc(UPLOAD_LIMITS.zipBytes + 1024)).expect(413);
    expect(res.body.error.code).toBe('UPLOAD_TOO_LARGE');
    expect(t.storage.objects.size).toBe(0);
    expect(await t.prisma.release.count({ where: { appId } })).toBe(0);
  }, 30_000);
});

describe('cancel', () => {
  it('cancels a release before approval, not after', async () => {
    const { user, auth } = await newUser();
    const appId = await newApp(auth);
    const id = (await upload(appId, auth).expect(202)).body.id as string;
    const res = await request(t.http).post(`/api/releases/${id}/cancel`).set(auth).expect(200);
    expect(res.body.status).toBe('CANCELLED');
    expect(await queue.getJob(`close-release-${id}`)).toBeDefined();
    expect(
      await t.prisma.auditLog.findFirst({ where: { targetId: id, action: 'release.cancelled' } }),
    ).toMatchObject({
      actorId: user.id,
    });

    const again = await request(t.http).post(`/api/releases/${id}/cancel`).set(auth).expect(409);
    expect(again.body.error.code).toBe('RELEASE_NOT_CANCELLABLE');
  });
});
