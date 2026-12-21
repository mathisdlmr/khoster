import { pendingReleaseSchema, releaseSchema } from '@khoster/contracts';
import { getQueueToken } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestApp } from '../../test/app';
import { makeZip } from '../../test/zip';
import { hashPassword } from '../auth/password';
import { RELEASES_QUEUE } from './releases.queue';

let t: Awaited<ReturnType<typeof startTestApp>>;
let queue: Queue;
let passwordHash: string;
let seq = 0;
const PASSWORD = 'correct horse battery staple';
const zip = makeZip([{ name: 'index.html', data: '<h1>hi</h1>' }]);
type Auth = Record<string, string>;

async function newUser(role: 'ADMIN' | 'USER' = 'USER') {
  const slug = `reviewer${++seq}`;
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

const upload = (appId: string, auth: Auth) =>
  request(t.http).post(`/api/apps/${appId}/releases`).set(auth).attach('file', zip, 'site.zip');

/** An app of a new user, with a release built and waiting for the admin. */
async function awaitingRelease() {
  const owner = await newUser();
  const appId = (
    await request(t.http)
      .post('/api/apps')
      .set(owner.auth)
      .send({ name: 'Site', slug: 'site', type: 'STATIC' })
      .expect(201)
  ).body.id as string;
  const id = (await upload(appId, owner.auth).expect(202)).body.id as string;
  // What process-upload and record-build leave behind.
  await t.prisma.release.update({
    where: { id },
    data: {
      status: 'AWAITING_APPROVAL',
      prNumber: 7,
      branch: `release/${owner.user.slug}/site/1`,
      headSha: 'abc',
      imageRef: 'ghcr.io/acme/khoster-apps/x',
      imageDigest: `sha256:${'a'.repeat(64)}`,
    },
  });
  return { owner, appId, id };
}

const approve = (id: string, auth: Auth) =>
  request(t.http).post(`/api/releases/${id}/approve`).set(auth);
const reject = (
  id: string,
  auth: Auth,
  body: object = { comment: 'Le site affiche une page vide.' },
) => request(t.http).post(`/api/releases/${id}/reject`).set(auth).send(body);
const status = async (id: string) =>
  (await t.prisma.release.findUniqueOrThrow({ where: { id } })).status;
const queued = async (name: string, id: string) =>
  (await queue.getJob(`${name}-${id}`)) !== undefined;

let admin: Awaited<ReturnType<typeof newUser>>;

beforeAll(async () => {
  t = await startTestApp();
  queue = t.app.get(getQueueToken(RELEASES_QUEUE));
  passwordHash = await hashPassword(PASSWORD);
  admin = await newUser('ADMIN');
}, 120_000);
afterAll(() => t?.stop());

describe('authorization', () => {
  it('lets only an admin list, approve and reject', async () => {
    const { owner, id } = await awaitingRelease();
    const calls = [
      (auth: Auth) => request(t.http).get('/api/releases/pending').set(auth),
      (auth: Auth) => approve(id, auth),
      (auth: Auth) => reject(id, auth),
    ];
    for (const call of calls) {
      await call({}).expect(401);
      await call(owner.auth).expect(403);
    }
    expect(await status(id)).toBe('AWAITING_APPROVAL');
  });
});

describe('GET /api/releases/pending', () => {
  it('lists the releases waiting for a verdict with their app', async () => {
    const { appId, id } = await awaitingRelease();
    const res = await request(t.http).get('/api/releases/pending').set(admin.auth).expect(200);
    const pending = pendingReleaseSchema.array().parse(res.body);
    const mine = pending.find((r) => r.id === id);
    expect(mine).toMatchObject({ status: 'AWAITING_APPROVAL', app: { id: appId, slug: 'site' } });
    expect(pending.every((r) => r.status === 'AWAITING_APPROVAL')).toBe(true);
  });
});

describe('POST /api/releases/:id/approve', () => {
  it('approves at once and queues the merge and deployment', async () => {
    const { id } = await awaitingRelease();
    const res = await approve(id, admin.auth).expect(200);
    expect(releaseSchema.parse(res.body).status).toBe('APPROVED');
    expect(t.approveJobs).toContain(id);
    const release = await t.prisma.release.findUniqueOrThrow({ where: { id } });
    expect(release).toMatchObject({ reviewedBy: admin.user.id, reviewedAt: expect.any(Date) });
    const audit = await t.prisma.auditLog.findFirst({
      where: { action: 'release.approved', targetId: id },
    });
    expect(audit?.actorId).toBe(admin.user.id);
  });

  it('refuses a release that is not waiting for approval, a second approval included', async () => {
    const { id } = await awaitingRelease();
    await approve(id, admin.auth).expect(200);
    const second = await approve(id, admin.auth).expect(409);
    expect(second.body.error.code).toBe('RELEASE_NOT_AWAITING_APPROVAL');
    await reject(id, admin.auth).expect(409);

    await t.prisma.release.update({ where: { id }, data: { status: 'BUILDING' } });
    await approve(id, admin.auth).expect(409);
    await request(t.http)
      .post('/api/releases/00000000-0000-7000-8000-000000000000/approve')
      .set(admin.auth)
      .expect(404);
  });

  it('wins or loses cleanly against a new upload', async () => {
    // Approval first: the upload is refused, the approved release stays.
    const a = await awaitingRelease();
    await approve(a.id, admin.auth).expect(200);
    const refused = await upload(a.appId, a.owner.auth).expect(409);
    expect(refused.body.error.code).toBe('RELEASE_IN_PROGRESS');
    expect(await status(a.id)).toBe('APPROVED');

    // Upload first: the release is cancelled and the approval is refused.
    const b = await awaitingRelease();
    await upload(b.appId, b.owner.auth).expect(202);
    expect(await status(b.id)).toBe('CANCELLED');
    await approve(b.id, admin.auth).expect(409);
    expect(t.approveJobs).not.toContain(b.id);
  });

  it('refuses a cancellation once approved', async () => {
    const { owner, id } = await awaitingRelease();
    await approve(id, admin.auth).expect(200);
    const res = await request(t.http)
      .post(`/api/releases/${id}/cancel`)
      .set(owner.auth)
      .expect(409);
    expect(res.body.error.code).toBe('RELEASE_NOT_CANCELLABLE');
  });
});

describe('POST /api/releases/:id/reject', () => {
  it('requires a comment', async () => {
    const { id } = await awaitingRelease();
    for (const body of [{}, { comment: '' }, { comment: '   ' }]) {
      const res = await reject(id, admin.auth, body).expect(400);
      expect(res.body.error.code).toBe('VALIDATION_FAILED');
    }
    expect(await status(id)).toBe('AWAITING_APPROVAL');
  });

  it('rejects with the comment shown to the user, and queues the PR closing', async () => {
    const { owner, id } = await awaitingRelease();
    const res = await reject(id, admin.auth, {
      comment: '  Le site affiche une page vide.  ',
    }).expect(200);
    expect(releaseSchema.parse(res.body)).toMatchObject({
      status: 'REJECTED',
      reviewComment: 'Le site affiche une page vide.',
    });
    expect(await queued('close-release', id)).toBe(true);
    expect(t.emails).toContainEqual({
      to: owner.user.email,
      template: 'release',
      props: expect.objectContaining({
        kind: 'rejected',
        reason: 'Le site affiche une page vide.',
      }),
    });
    const details = await request(t.http).get(`/api/releases/${id}`).set(owner.auth).expect(200);
    expect(details.body.events.at(-1)).toMatchObject({
      toStatus: 'REJECTED',
      message: 'Refusée : Le site affiche une page vide.',
    });
    await approve(id, admin.auth).expect(409);
  });
});
