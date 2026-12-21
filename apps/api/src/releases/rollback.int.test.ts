import { releaseSchema } from '@khoster/contracts';
import { getQueueToken } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestApp } from '../../test/app';
import { hashPassword } from '../auth/password';
import type { ReleaseStatus } from '../generated/prisma/client';
import { RELEASES_QUEUE } from './releases.queue';

let t: Awaited<ReturnType<typeof startTestApp>>;
let queue: Queue;
let passwordHash: string;
let seq = 0;
const PASSWORD = 'correct horse battery staple';
type Auth = Record<string, string>;

async function newUser(role: 'ADMIN' | 'USER' = 'USER') {
  const slug = `roller${++seq}`;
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

const digest = (n: number) => `sha256:${String(n).repeat(64).slice(0, 64)}`;

/** An app whose release 1 was replaced by release 2, live; `open` adds a release 3 in progress. */
async function history(open?: ReleaseStatus) {
  const owner = await newUser();
  const app = await t.prisma.app.create({
    data: {
      ownerId: owner.user.id,
      slug: 'site',
      name: 'Site',
      type: 'STATIC',
      hostname: `site-${owner.user.slug}.example`,
    },
  });
  const release = (number: number, status: ReleaseStatus) =>
    t.prisma.release.create({
      data: {
        appId: app.id,
        number,
        status,
        createdBy: owner.user.id,
        imageRef: 'ghcr.io/acme/khoster-apps/x',
        imageDigest: digest(number),
        gitTag: `${owner.user.slug}-site-r${number}`,
        buildRunUrl: `https://github.com/run/${number}`,
      },
    });
  const old = await release(1, 'SUPERSEDED');
  const live = await release(2, 'LIVE');
  const pending = open ? await release(3, open) : undefined;
  return { owner, app, old, live, pending };
}

const rollback = (id: string, auth: Auth) =>
  request(t.http).post(`/api/releases/${id}/rollback`).set(auth);

let admin: Awaited<ReturnType<typeof newUser>>;

beforeAll(async () => {
  t = await startTestApp();
  queue = t.app.get(getQueueToken(RELEASES_QUEUE));
  passwordHash = await hashPassword(PASSWORD);
  admin = await newUser('ADMIN');
}, 120_000);
afterAll(() => t?.stop());

describe('POST /api/releases/:id/rollback', () => {
  it('deploys the old image again in a new approved release, without a build or a review', async () => {
    const h = await history();
    const before = t.approveJobs.length;
    const res = await rollback(h.old.id, h.owner.auth).expect(201);
    const body = releaseSchema.parse(res.body);
    expect(body).toMatchObject({
      number: 3,
      status: 'APPROVED',
      rollbackOf: h.old.id,
      imageDigest: digest(1),
      prUrl: null,
    });
    const row = await t.prisma.release.findUniqueOrThrow({
      where: { id: body.id },
      include: { events: true },
    });
    expect(row.gitTag).toBe(h.old.gitTag);
    expect(row.events.map((e) => e.toStatus)).toEqual(['APPROVED']);
    expect(t.approveJobs.slice(before)).toEqual([body.id]);
    const audit = await t.prisma.auditLog.findFirst({
      where: { action: 'release.rolled_back', targetId: body.id },
    });
    expect(audit?.metadata).toMatchObject({ from: 1, number: 3 });
  });

  it('is open to the admin, hidden from another user and anonymous', async () => {
    const h = await history();
    const other = await newUser();
    await rollback(h.old.id, other.auth).expect(404);
    await request(t.http).post(`/api/releases/${h.old.id}/rollback`).expect(401);
    await rollback(h.old.id, admin.auth).expect(201);
  });

  it('only rolls back to a replaced release', async () => {
    const h = await history();
    const res = await rollback(h.live.id, h.owner.auth).expect(409);
    expect(res.body.error.code).toBe('RELEASE_NOT_ROLLBACKABLE');
  });

  it('cancels a release still waiting, like an upload', async () => {
    const h = await history('AWAITING_APPROVAL');
    await rollback(h.old.id, h.owner.auth).expect(201);
    expect(
      (await t.prisma.release.findUniqueOrThrow({ where: { id: h.pending!.id } })).status,
    ).toBe('CANCELLED');
    expect(await queue.getJob(`close-release-${h.pending!.id}`)).toBeDefined();
  });

  it('waits for a deployment under way', async () => {
    const h = await history('DEPLOYING');
    const res = await rollback(h.old.id, h.owner.auth).expect(409);
    expect(res.body.error.code).toBe('RELEASE_IN_PROGRESS');
  });
});
