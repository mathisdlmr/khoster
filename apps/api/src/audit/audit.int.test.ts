import { auditPageSchema } from '@khoster/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestApp } from '../../test/app';
import { hashPassword } from '../auth/password';

let t: Awaited<ReturnType<typeof startTestApp>>;
let passwordHash: string;
let seq = 0;
const PASSWORD = 'correct horse battery staple';

async function newUser(role: 'ADMIN' | 'USER' = 'USER') {
  const slug = `audited${++seq}`;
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

beforeAll(async () => {
  t = await startTestApp();
  passwordHash = await hashPassword(PASSWORD);
}, 120_000);
afterAll(() => t?.stop());

describe('GET /api/audit', () => {
  it('is for the admin only', async () => {
    const user = await newUser();
    await request(t.http).get('/api/audit').expect(401);
    await request(t.http).get('/api/audit').set(user.auth).expect(403);
  });

  it('pages through one actor, newest first, without gaps nor repeats', async () => {
    const admin = await newUser('ADMIN');
    const actor = await newUser(); // its login wrote one auth.login line
    for (let i = 0; i < 60; i++) {
      await t.prisma.auditLog.create({
        data: { actorId: actor.user.id, action: 'app.updated', metadata: { i } },
      });
    }
    const page = async (cursor?: string) =>
      auditPageSchema.parse(
        (
          await request(t.http)
            .get('/api/audit')
            .query({ actorId: actor.user.id, ...(cursor && { cursor }) })
            .set(admin.auth)
            .expect(200)
        ).body,
      );
    const first = await page();
    expect(first.items).toHaveLength(50);
    expect(first.items[0]).toMatchObject({
      action: 'app.updated',
      metadata: { i: 59 },
      actor: { id: actor.user.id, slug: actor.user.slug },
    });
    const second = await page(first.nextCursor!);
    expect(second.items).toHaveLength(11);
    expect(second.nextCursor).toBeNull();
    expect(second.items.at(-1)!.action).toBe('auth.login');
    const ids = [...first.items, ...second.items].map((e) => e.id);
    expect(new Set(ids).size).toBe(61);
  });

  it('filters on the domain of the action', async () => {
    const admin = await newUser('ADMIN');
    const res = await request(t.http).get('/api/audit?domain=auth').set(admin.auth).expect(200);
    const { items } = auditPageSchema.parse(res.body);
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((e) => e.action.startsWith('auth.'))).toBe(true);
    await request(t.http).get('/api/audit?domain=nope').set(admin.auth).expect(400);
  });
});
