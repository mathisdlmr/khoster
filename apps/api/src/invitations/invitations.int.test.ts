import { adminUserSchema, authResponseSchema, invitationSchema } from '@khoster/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestApp } from '../../test/app';
import { hashPassword } from '../auth/password';
import { sha256 } from '../auth/tokens';
import type { SendEmailJob } from '../notifications/notifications.queue';

const PASSWORD = 'correct horse battery staple';
let t: Awaited<ReturnType<typeof startTestApp>>;
let passwordHash: string;
let adminToken: string;
let userToken: string;
let seq = 0;
const ip = () => `203.0.113.${++seq % 250}`;

async function newUser(role: 'ADMIN' | 'USER' = 'USER') {
  const slug = `member${++seq}`;
  const user = await t.prisma.user.create({
    data: { email: `${slug}@example.com`, slug, displayName: slug, role, passwordHash },
  });
  const res = await request(t.http)
    .post('/api/auth/login')
    .set('X-Forwarded-For', ip())
    .send({ email: user.email, password: PASSWORD })
    .expect(200);
  return {
    user,
    token: res.body.accessToken as string,
    cookie: String(res.headers['set-cookie']).split(';')[0]!,
  };
}

beforeAll(async () => {
  t = await startTestApp();
  passwordHash = await hashPassword(PASSWORD);
  adminToken = (await newUser('ADMIN')).token;
  userToken = (await newUser()).token;
}, 120_000);

afterAll(() => t?.stop());

const asAdmin = () => ({ Authorization: `Bearer ${adminToken}` });
const lastEmail = () => t.emails.at(-1) as SendEmailJob;
const tokenFrom = (url: string) => url.split('/').at(-1)!;

async function invite(email: string) {
  const res = await request(t.http)
    .post('/api/invitations')
    .set(asAdmin())
    .send({ email })
    .expect(201);
  const job = lastEmail() as SendEmailJob<'invitation'>;
  expect(job).toMatchObject({ to: email, template: 'invitation' });
  return { invitation: invitationSchema.parse(res.body), token: tokenFrom(job.props.inviteUrl) };
}

const register = (body: Record<string, unknown>) =>
  request(t.http).post('/api/auth/register').send(body);

describe('admin routes: authorization matrix', () => {
  const routes: [string, string][] = [
    ['post', '/api/invitations'],
    ['get', '/api/invitations'],
    ['delete', '/api/invitations/00000000-0000-7000-8000-000000000000'],
    ['get', '/api/users'],
    ['post', '/api/users/00000000-0000-7000-8000-000000000000/disable'],
    ['post', '/api/users/00000000-0000-7000-8000-000000000000/enable'],
  ];

  it.each(routes)('%s %s: anonymous 401, user 403, admin allowed', async (method, path) => {
    const call = () =>
      (request(t.http) as unknown as Record<string, (p: string) => request.Test>)[method]!(path);
    await call().expect(401);
    await call().set('Authorization', `Bearer ${userToken}`).expect(403);
    const res = await call()
      .set(asAdmin())
      .send({ email: `matrix${++seq}@example.com` });
    expect([200, 201, 204, 404]).toContain(res.status);
  });
});

describe('invitations', () => {
  it('creates, lists and revokes; the email carries a single-use link', async () => {
    const { invitation, token } = await invite('carol@example.com');
    expect(lastEmail().props).toMatchObject({ inviteUrl: `http://localhost:3000/invite/${token}` });
    // Only the hash is stored.
    expect(
      await t.prisma.invitation.findUnique({ where: { tokenHash: sha256(token) } }),
    ).not.toBeNull();

    const list = await request(t.http).get('/api/invitations').set(asAdmin()).expect(200);
    expect(list.body.map((i: { id: string }) => i.id)).toContain(invitation.id);

    await request(t.http).delete(`/api/invitations/${invitation.id}`).set(asAdmin()).expect(204);
    await request(t.http).post('/api/auth/invitation').send({ token }).expect(400);
  });

  it('inviting again revokes the previous link', async () => {
    const first = await invite('dave@example.com');
    await invite('dave@example.com');
    await request(t.http).post('/api/auth/invitation').send({ token: first.token }).expect(400);
  });

  it('refuses to invite an existing user', async () => {
    const { user } = await newUser();
    const res = await request(t.http)
      .post('/api/invitations')
      .set(asAdmin())
      .send({ email: user.email })
      .expect(409);
    expect(res.body.error.code).toBe('EMAIL_TAKEN');
  });
});

describe('registration', () => {
  it('shows the invited email, creates the account once and opens a session', async () => {
    const { token } = await invite('Erin.Doe@example.com');
    const details = await request(t.http).post('/api/auth/invitation').send({ token }).expect(200);
    expect(details.body).toEqual({ email: 'Erin.Doe@example.com', suggestedSlug: 'erindoe' });

    const res = await register({
      token,
      displayName: 'Erin',
      slug: 'erin',
      password: PASSWORD,
    }).expect(201);
    expect(authResponseSchema.parse(res.body).user).toMatchObject({ slug: 'erin', role: 'USER' });
    expect(String(res.headers['set-cookie'])).toContain('__Host-khoster_rt=');
    // Its tenant (namespace tenant-erin) is requested from the gitops queue.
    expect(t.tenantJobs).toContain(authResponseSchema.parse(res.body).user.id);

    const again = await register({
      token,
      displayName: 'Erin',
      slug: 'erin2',
      password: PASSWORD,
    }).expect(400);
    expect(again.body.error.code).toBe('INVITATION_INVALID');
  });

  it('rejects an expired invitation', async () => {
    const { invitation, token } = await invite('frank@example.com');
    await t.prisma.invitation.update({
      where: { id: invitation.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await register({ token, displayName: 'Frank', slug: 'frank', password: PASSWORD }).expect(400);
  });

  it('rejects reserved, malformed and taken slugs, and short passwords', async () => {
    const { token } = await invite('grace@example.com');
    const { user } = await newUser();
    for (const slug of ['admin', 'netchecka', 'Grace', 'g-race', '1grace']) {
      const res = await register({ token, displayName: 'Grace', slug, password: PASSWORD }).expect(
        400,
      );
      expect(res.body.error.code).toBe('VALIDATION_FAILED');
    }
    const taken = await register({
      token,
      displayName: 'Grace',
      slug: user.slug,
      password: PASSWORD,
    }).expect(409);
    expect(taken.body.error.code).toBe('SLUG_TAKEN');
    await register({ token, displayName: 'Grace', slug: 'grace', password: 'short' }).expect(400);
    // None of the failures spent the invitation.
    await register({ token, displayName: 'Grace', slug: 'grace', password: PASSWORD }).expect(201);
  });
});

describe('password reset', () => {
  const forgot = (email: string, from = ip()) =>
    request(t.http).post('/api/auth/forgot-password').set('X-Forwarded-For', from).send({ email });

  it('answers the same whether the email exists or not, and only mails real users', async () => {
    const { user } = await newUser();
    const before = t.emails.length;
    const known = await forgot(user.email).expect(204);
    const unknown = await forgot('ghost@example.com').expect(204);
    expect(known.body).toEqual(unknown.body);
    expect(t.emails.length).toBe(before + 1);
    expect(lastEmail()).toMatchObject({ to: user.email, template: 'passwordReset' });
  });

  it('resets once, closes every session, and the new password works', async () => {
    const { user, cookie } = await newUser();
    await forgot(user.email).expect(204);
    const token = tokenFrom((lastEmail() as SendEmailJob<'passwordReset'>).props.resetUrl);
    const newPassword = 'a brand new passphrase';

    await request(t.http)
      .post('/api/auth/reset-password')
      .send({ token, password: newPassword })
      .expect(204);
    await request(t.http)
      .post('/api/auth/reset-password')
      .send({ token, password: newPassword })
      .expect(400);
    await request(t.http).post('/api/auth/refresh').set('Cookie', cookie).expect(401);

    const login = (password: string) =>
      request(t.http)
        .post('/api/auth/login')
        .set('X-Forwarded-For', ip())
        .send({ email: user.email, password });
    await login(PASSWORD).expect(401);
    await login(newPassword).expect(200);
  });

  it('limits requests to 3 per hour per email', async () => {
    const { user } = await newUser();
    for (let i = 0; i < 3; i++) await forgot(user.email).expect(204);
    await forgot(user.email).expect(429);
  });
});

describe('users (admin)', () => {
  it('lists users', async () => {
    const res = await request(t.http).get('/api/users').set(asAdmin()).expect(200);
    expect(res.body.length).toBeGreaterThan(0);
    res.body.forEach((u: unknown) => adminUserSchema.parse(u));
  });

  it('disabling revokes sessions and blocks login; enabling restores it', async () => {
    const { user, cookie } = await newUser();
    const res = await request(t.http)
      .post(`/api/users/${user.id}/disable`)
      .set(asAdmin())
      .expect(200);
    expect(res.body.status).toBe('DISABLED');
    await request(t.http).post('/api/auth/refresh').set('Cookie', cookie).expect(401);
    const login = () =>
      request(t.http)
        .post('/api/auth/login')
        .set('X-Forwarded-For', ip())
        .send({ email: user.email, password: PASSWORD });
    await login().expect(401);

    await request(t.http).post(`/api/users/${user.id}/enable`).set(asAdmin()).expect(200);
    await login().expect(200);
  });

  it('an admin cannot disable themselves', async () => {
    const admin = await newUser('ADMIN');
    const res = await request(t.http)
      .post(`/api/users/${admin.user.id}/disable`)
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(400);
    expect(res.body.error.code).toBe('CANNOT_CHANGE_SELF');
  });
});
