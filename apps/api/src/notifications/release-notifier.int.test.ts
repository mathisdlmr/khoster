import type { ReleaseProps } from '@khoster/emails';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startPostgres } from '../../test/postgres';
import type { Config } from '../config';
import { PrismaService } from '../prisma/prisma.service';
import type { NotificationsService } from './notifications.service';
import { ReleaseNotifier } from './release-notifier';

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

const user = (role: 'ADMIN' | 'USER', status: 'ACTIVE' | 'DISABLED' = 'ACTIVE') => {
  const slug = `notified${++seq}`;
  return prisma.user.create({
    data: {
      email: `${slug}@example.com`,
      slug,
      displayName: `Paule ${seq}`,
      role,
      status,
      passwordHash: 'x',
    },
  });
};

async function setup(ownerStatus: 'ACTIVE' | 'DISABLED' = 'ACTIVE') {
  const owner = await user('USER', ownerStatus);
  const app = await prisma.app.create({
    data: {
      ownerId: owner.id,
      slug: 'site',
      name: 'Recettes',
      type: 'STATIC',
      hostname: `site-${owner.slug}.mdlmr.fr`,
    },
  });
  const release = await prisma.release.create({
    data: {
      appId: app.id,
      number: 2,
      createdBy: owner.id,
      reviewComment: 'Page vide.',
      failureReason: 'Rollout raté.',
      buildRunUrl: 'https://github.com/run/1',
    },
  });
  const sent: { to: string; props: ReleaseProps }[] = [];
  const notifications = {
    sendEmail: async (to: string, _template: string, props: ReleaseProps) =>
      void sent.push({ to, props }),
  } as unknown as NotificationsService;
  const notifier = new ReleaseNotifier(prisma, notifications, { WEB_URL: 'https://k' } as Config);
  return { owner, app, release, sent, notifier };
}

describe('ReleaseNotifier', () => {
  it('tells every active admin that a release waits, with a link to the queue', async () => {
    const admin = await user('ADMIN');
    const disabled = await user('ADMIN', 'DISABLED');
    const t = await setup();
    await t.notifier.notify(t.release.id, 'awaitingApproval');
    const to = t.sent.map((s) => s.to);
    expect(to).toContain(admin.email);
    expect(to).not.toContain(disabled.email);
    expect(to).not.toContain(t.owner.email);
    expect(t.sent[0]!.props).toMatchObject({
      kind: 'awaitingApproval',
      appName: 'Recettes',
      releaseNumber: 2,
      authorName: t.owner.displayName,
      actionUrl: 'https://k/admin/releases',
    });
  });

  it('tells the owner the verdict, with the reason that goes with it', async () => {
    const t = await setup();
    await t.notifier.notify(t.release.id, 'rejected');
    await t.notifier.notify(t.release.id, 'deployFailed');
    await t.notifier.notify(t.release.id, 'live');
    expect(t.sent.map((s) => s.to)).toEqual([t.owner.email, t.owner.email, t.owner.email]);
    expect(t.sent[0]!.props).toMatchObject({
      reason: 'Page vide.',
      actionUrl: `https://k/apps/${t.app.id}`,
    });
    expect(t.sent[1]!.props.reason).toBe('Rollout raté.');
    expect(t.sent[2]!.props.siteUrl).toBe(`https://site-${t.owner.slug}.mdlmr.fr`);
  });

  it('sends nothing to a disabled owner, and never throws', async () => {
    const t = await setup('DISABLED');
    await t.notifier.notify(t.release.id, 'live');
    expect(t.sent).toHaveLength(0);
    await expect(
      t.notifier.notify('00000000-0000-7000-8000-000000000000', 'live'),
    ).resolves.toBeUndefined();
  });
});
