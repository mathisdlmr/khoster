import { authResponseSchema, errorResponseSchema } from '@khoster/contracts';
import { Controller, Get } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestApp } from '../../test/app';
import { UsersService } from '../users/users.service';
import { Roles } from './decorators';
import { hashPassword } from './password';

@Controller('test-admin')
class AdminOnlyController {
  @Roles('ADMIN')
  @Get()
  ok() {
    return { ok: true };
  }
}

const PASSWORD = 'correct horse battery staple';
let t: Awaited<ReturnType<typeof startTestApp>>;
let passwordHash: string;
let seq = 0;

beforeAll(async () => {
  t = await startTestApp({ controllers: [AdminOnlyController] });
  passwordHash = await hashPassword(PASSWORD);
}, 120_000);

afterAll(() => t?.stop());

/** A fresh user per test: the per-email rate limit must not leak between tests. */
async function newUser(role: 'ADMIN' | 'USER' = 'USER', status: 'ACTIVE' | 'DISABLED' = 'ACTIVE') {
  const slug = `user${++seq}`;
  return t.prisma.user.create({
    data: { email: `${slug}@example.com`, slug, displayName: slug, role, status, passwordHash },
  });
}

/** Distinct client IPs (X-Forwarded-For is trusted from loopback) keep the per-IP limit apart. */
const login = (email: string, password = PASSWORD, ip = `203.0.113.${++seq % 250}`) =>
  request(t.http).post('/api/auth/login').set('X-Forwarded-For', ip).send({ email, password });

const refreshCookie = (res: request.Response) =>
  ([] as string[])
    .concat(res.headers['set-cookie'] ?? [])
    .find((c) => c.startsWith('__Host-khoster_rt='));
const cookieValue = (res: request.Response) => refreshCookie(res)?.split(';')[0];
const refresh = (cookie: string | undefined) =>
  request(t.http)
    .post('/api/auth/refresh')
    .set('Cookie', cookie ?? '');

describe('login', () => {
  it('returns an access token and sets a locked-down refresh cookie', async () => {
    const user = await newUser();
    const res = await login(user.email).expect(200);

    expect(authResponseSchema.parse(res.body).user).toMatchObject({ id: user.id, role: 'USER' });
    const cookie = refreshCookie(res)!;
    for (const attr of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/', 'Max-Age=604800']) {
      expect(cookie).toContain(attr);
    }
  });

  it('gives the same answer for a wrong password and an unknown email', async () => {
    const user = await newUser();
    const wrong = await login(user.email, 'not the password').expect(401);
    const unknown = await login('nobody@example.com').expect(401);
    expect(wrong.body).toEqual(unknown.body);
    expect(errorResponseSchema.parse(wrong.body).error.code).toBe('INVALID_CREDENTIALS');
  });

  it('refuses a disabled account', async () => {
    const user = await newUser('USER', 'DISABLED');
    await login(user.email).expect(401);
  });
});

describe('refresh', () => {
  it('rotates the token, and reusing a rotated token revokes the whole family', async () => {
    const user = await newUser();
    const first = cookieValue(await login(user.email).expect(200));

    const rotated = await refresh(first).expect(200);
    const second = cookieValue(rotated);
    expect(second).toBeDefined();
    expect(second).not.toBe(first);
    await request(t.http)
      .get('/api/auth/me')
      .auth(rotated.body.accessToken, { type: 'bearer' })
      .expect(200);

    await refresh(first).expect(401); // replay of a spent token
    await refresh(second).expect(401); // the legitimate successor is revoked too
    const audit = await t.prisma.auditLog.findFirst({
      where: { action: 'auth.refresh_reused', targetId: user.id },
    });
    expect(audit).not.toBeNull();
  });

  it('refuses a missing or unknown cookie', async () => {
    await refresh(undefined).expect(401);
    await refresh('__Host-khoster_rt=forged').expect(401);
  });
});

describe('logout', () => {
  it('revokes the current session and clears the cookie', async () => {
    const user = await newUser();
    const cookie = cookieValue(await login(user.email).expect(200));

    const res = await request(t.http).post('/api/auth/logout').set('Cookie', cookie!).expect(204);
    expect(refreshCookie(res)).toMatch(/Expires=Thu, 01 Jan 1970/);
    await refresh(cookie).expect(401);
  });

  it('logout-all revokes every session of the user', async () => {
    const user = await newUser();
    const a = await login(user.email).expect(200);
    const b = cookieValue(await login(user.email).expect(200));

    await request(t.http)
      .post('/api/auth/logout-all')
      .auth(a.body.accessToken, { type: 'bearer' })
      .expect(204);
    await refresh(b).expect(401);
  });
});

describe('rate limiting', () => {
  it('blocks the 6th attempt on one email within a minute, whatever the IP', async () => {
    const user = await newUser();
    for (let i = 0; i < 5; i++) await login(user.email, 'wrong password').expect(401);
    const res = await login(user.email).expect(429);
    expect(res.body.error.code).toBe('TOO_MANY_REQUESTS');
  });

  it('blocks the 6th attempt from one IP, whatever the email', async () => {
    for (let i = 0; i < 5; i++)
      await login(`nobody${i}@example.com`, PASSWORD, '198.51.100.7').expect(401);
    await login('nobody9@example.com', PASSWORD, '198.51.100.7').expect(429);
  });
});

describe('authorization matrix', () => {
  const get = (path: string, token?: string) => {
    const req = request(t.http).get(path);
    return token ? req.auth(token, { type: 'bearer' }) : req;
  };

  it('anonymous: 401 on protected routes', async () => {
    await get('/api/auth/me').expect(401);
    await get('/api/test-admin').expect(401);
    await get('/api/auth/me', 'not.a.jwt').expect(401);
  });

  it('user: own profile yes, admin route no', async () => {
    const user = await newUser();
    const { accessToken } = (await login(user.email).expect(200)).body;
    expect((await get('/api/auth/me', accessToken).expect(200)).body.id).toBe(user.id);
    await get('/api/test-admin', accessToken).expect(403);
  });

  it('admin: both', async () => {
    const admin = await newUser('ADMIN');
    const { accessToken } = (await login(admin.email).expect(200)).body;
    await get('/api/auth/me', accessToken).expect(200);
    await get('/api/test-admin', accessToken).expect(200);
  });
});

describe('create-admin (CLI)', () => {
  it('creates an admin whose temporary password works', async () => {
    const { user, password } = await t.app.get(UsersService).createAdmin({
      email: 'boss@example.com',
      displayName: 'Boss',
      slug: 'boss',
    });
    expect(user.role).toBe('ADMIN');
    await login('boss@example.com', password).expect(200);
  });

  it('rejects an invalid or reserved slug', async () => {
    const users = t.app.get(UsersService);
    await expect(
      users.createAdmin({ email: 'a@example.com', displayName: 'A', slug: 'admin' }),
    ).rejects.toThrow(/reserved/);
    await expect(
      users.createAdmin({ email: 'b@example.com', displayName: 'B', slug: 'Bad-Slug' }),
    ).rejects.toThrow(/Invalid slug/);
  });
});

describe('same-origin guard (Sec-Fetch-Site)', () => {
  it('lets same-origin requests and non-browser clients (no header) through', async () => {
    const user = await newUser();
    await login(user.email).set('Sec-Fetch-Site', 'same-origin').expect(200);
    await login(user.email).expect(200);
  });

  it.each(['same-site', 'cross-site', 'none'])('refuses a %s login', async (site) => {
    const user = await newUser();
    const res = await login(user.email).set('Sec-Fetch-Site', site).expect(403);
    expect(res.body.error.code).toBe('CROSS_SITE_REQUEST');
  });

  it('a tenant site cannot force a rotation or a logout: the session survives', async () => {
    const user = await newUser();
    const cookie = cookieValue(await login(user.email).expect(200));

    await refresh(cookie).set('Sec-Fetch-Site', 'same-site').expect(403);
    await request(t.http)
      .post('/api/auth/logout')
      .set('Cookie', cookie!)
      .set('Sec-Fetch-Site', 'same-site')
      .expect(403);
    await refresh(cookie).set('Sec-Fetch-Site', 'same-origin').expect(200);
  });

  it('also covers registration routes', async () => {
    await request(t.http)
      .post('/api/auth/register')
      .set('Sec-Fetch-Site', 'same-site')
      .send({ token: 'x', displayName: 'x', slug: 'xx', password: 'x'.repeat(12) })
      .expect(403);
  });
});
