import { getQueueToken } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { createHmac, randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestApp } from '../../test/app';
import type { ReleaseStatus } from '../generated/prisma/client';
import { RELEASES_QUEUE } from '../releases/releases.queue';
import { validSignature } from './signature';

const SECRET = 'test-webhook-secret'; // vitest.config.ts
const REPO = { full_name: 'Acme/khoster-builds' };
let t: Awaited<ReturnType<typeof startTestApp>>;
let queue: Queue;
let seq = 0;

beforeAll(async () => {
  t = await startTestApp();
  queue = t.app.get(getQueueToken(RELEASES_QUEUE));
}, 120_000);
afterAll(() => t?.stop());

const sign = (body: string, secret = SECRET) =>
  `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;

function send(
  event: string,
  payload: object,
  options: { delivery?: string; signature?: string } = {},
) {
  const body = JSON.stringify(payload);
  return request(t.http)
    .post('/api/webhooks/github')
    .set('Content-Type', 'application/json')
    .set('X-GitHub-Event', event)
    .set('X-GitHub-Delivery', options.delivery ?? randomUUID())
    .set('X-Hub-Signature-256', options.signature ?? sign(body))
    .send(body);
}

/** A release with its PR open, in `status`. */
async function release(status: ReleaseStatus = 'BUILDING') {
  const slug = `hooked${++seq}`;
  const user = await t.prisma.user.create({
    data: { email: `${slug}@example.com`, slug, displayName: slug, passwordHash: 'x' },
  });
  const app = await t.prisma.app.create({
    data: {
      ownerId: user.id,
      slug: 'site',
      name: 'Site',
      type: 'STATIC',
      hostname: `site-${slug}.example`,
    },
  });
  const branch = `release/${slug}/site/1`;
  const row = await t.prisma.release.create({
    data: {
      appId: app.id,
      number: 1,
      createdBy: user.id,
      status,
      branch,
      prNumber: seq,
      headSha: `head${seq}`,
    },
  });
  const get = () =>
    t.prisma.release.findUniqueOrThrow({ where: { id: row.id }, include: { events: true } });
  return { ...row, branch, get, ownerEmail: user.email };
}

const workflowRun = (
  r: { branch: string; headSha: string | null },
  conclusion: string,
  extra: object = {},
) => ({
  action: 'completed',
  repository: REPO,
  workflow_run: {
    id: 1000 + seq,
    path: '.github/workflows/build.yaml',
    head_branch: r.branch,
    head_sha: r.headSha,
    conclusion,
    html_url: `https://github.com/Acme/khoster-builds/actions/runs/${1000 + seq}`,
    ...extra,
  },
});
const prClosed = (r: { branch: string; prNumber: number | null }, merged = false) => ({
  action: 'closed',
  repository: REPO,
  pull_request: { number: r.prNumber, merged, head: { ref: r.branch } },
});

describe('signature', () => {
  it('compares the HMAC of the raw body', () => {
    const body = Buffer.from('{"a":1}');
    expect(validSignature(SECRET, body, sign('{"a":1}'))).toBe(true);
    expect(validSignature(SECRET, body, sign('{"a": 1}'))).toBe(false); // same JSON, other bytes
    expect(validSignature(SECRET, body, sign('{"a":1}', 'other'))).toBe(false);
    expect(validSignature(SECRET, body, 'sha256=00')).toBe(false);
    expect(validSignature(SECRET, body, undefined)).toBe(false);
  });

  it('refuses a webhook without a valid signature, before acting on it', async () => {
    const r = await release();
    for (const signature of ['', 'sha256=deadbeef', sign('{}')]) {
      const res = await send('pull_request', prClosed(r), { signature }).expect(401);
      expect(res.body.error.code).toBe('INVALID_SIGNATURE');
    }
    expect((await r.get()).status).toBe('BUILDING');
    expect(await t.prisma.webhookDelivery.count()).toBe(0);
  });

  it('answers 204 to a ping and to events of other repos', async () => {
    await send('ping', { zen: 'Keep it logically awesome.', hook_id: 1 }).expect(204);
    const r = await release();
    await send('pull_request', { ...prClosed(r), repository: { full_name: 'evil/repo' } }).expect(
      204,
    );
    expect((await r.get()).status).toBe('BUILDING');
  });

  it('keeps a delivery for the wrong repo replayable once the configuration is fixed', async () => {
    const r = await release();
    const delivery = randomUUID();
    const wrong = { ...prClosed(r), repository: { full_name: 'Acme/khoster-builds-dev' } };
    await send('pull_request', wrong, { delivery }).expect(204);
    expect(
      await t.prisma.webhookDelivery.findUnique({ where: { deliveryId: delivery } }),
    ).toMatchObject({
      processedAt: null,
      error: expect.stringContaining('expected acme/khoster-builds'),
    });
    // Redelivered (same id) with the expected repo: processed this time.
    await send('pull_request', prClosed(r), { delivery }).expect(204);
    expect((await r.get()).status).toBe('CANCELLED');
  });
});

describe('workflow_run', () => {
  it('queues record-build when the build of the release head succeeds', async () => {
    const r = await release();
    await send('workflow_run', workflowRun(r, 'success')).expect(204);
    const jobs = await queue.getJobs(['waiting', 'delayed', 'prioritized']);
    const job = jobs.find((j) => j.name === 'record-build' && j.data.releaseId === r.id);
    expect(job?.data).toMatchObject({
      runId: 1000 + seq,
      runUrl: expect.stringContaining('/actions/runs/'),
    });
    expect((await r.get()).status).toBe('BUILDING'); // the worker moves it
  });

  it('fails the release with the run link when the build fails', async () => {
    const r = await release();
    await send('workflow_run', workflowRun(r, 'failure')).expect(204);
    const after = await r.get();
    expect(after.status).toBe('BUILD_FAILED');
    expect(after.buildRunUrl).toContain('/actions/runs/');
    expect(after.failureReason).toMatch(/logs du run/);
    expect(t.emails).toContainEqual({
      to: r.ownerEmail,
      template: 'release',
      props: expect.objectContaining({ kind: 'buildFailed', runUrl: after.buildRunUrl }),
    });
  });

  it('ignores a run of an older push, of another workflow, or for a release that moved on', async () => {
    const r = await release();
    await send('workflow_run', workflowRun({ ...r, headSha: 'stale' }, 'failure')).expect(204);
    await send(
      'workflow_run',
      workflowRun(r, 'failure', { path: '.github/workflows/other.yaml' }),
    ).expect(204);
    expect((await r.get()).status).toBe('BUILDING');

    const cancelled = await release('CANCELLED');
    await send('workflow_run', workflowRun(cancelled, 'failure')).expect(204);
    expect((await cancelled.get()).status).toBe('CANCELLED');
  });

  it('processes a delivery once, even when GitHub redelivers it', async () => {
    const r = await release();
    const delivery = randomUUID();
    await send('workflow_run', workflowRun(r, 'failure'), { delivery }).expect(204);
    await send('workflow_run', workflowRun(r, 'failure'), { delivery }).expect(204);
    expect((await r.get()).events).toHaveLength(1);
    expect(
      await t.prisma.webhookDelivery.findUnique({ where: { deliveryId: delivery } }),
    ).toMatchObject({
      event: 'workflow_run',
      processedAt: expect.any(Date),
      error: null,
    });
  });
});

describe('pull_request closed', () => {
  it('cancels a release whose PR was closed on GitHub', async () => {
    const r = await release('AWAITING_APPROVAL');
    await send('pull_request', prClosed(r)).expect(204);
    const after = await r.get();
    expect(after.status).toBe('CANCELLED');
    expect(after.events[0]!.message).toBe('PR fermée sur GitHub.');
  });

  it('ignores a merged PR and a release already approved, rejected or cancelled', async () => {
    const merged = await release('AWAITING_APPROVAL');
    await send('pull_request', prClosed(merged, true)).expect(204);
    expect((await merged.get()).status).toBe('AWAITING_APPROVAL');

    // REJECTED: close-release closes the PR, whose webhook follows.
    for (const status of ['APPROVED', 'DEPLOYING', 'REJECTED', 'CANCELLED'] as const) {
      const r = await release(status);
      await send('pull_request', prClosed(r)).expect(204);
      expect((await r.get()).status).toBe(status);
    }
  });
});
