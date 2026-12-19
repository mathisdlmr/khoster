import { execFileSync } from 'node:child_process';
import { expect, type Page, test } from '@playwright/test';

const MAILPIT = 'http://localhost:8025';
// Unique per run: the e2e test shares the dev database and Mailpit.
const run = Date.now().toString(36);
const admin = { email: `e2e-admin-${run}@example.com`, password: '' };
const user = {
  email: `e2e-user-${run}@example.com`,
  name: 'Alice',
  slug: `u${run}`,
  password: 'correct-horse-battery',
};

test.beforeAll(() => {
  const out = execFileSync(
    'node',
    [
      '--env-file=../../.env.example',
      'dist/cli.js',
      'create-admin',
      '--email',
      admin.email,
      '--slug',
      `a${run}`,
      '--name',
      'Chef',
    ],
    { cwd: '../api', encoding: 'utf8' },
  );
  admin.password = /shown only once: (\S+)/.exec(out)![1]!;
});

async function login(page: Page, email: string, password: string, next = '/') {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Mot de passe').fill(password);
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await page.waitForURL(next);
}

/** Invitation link from the email, read through the Mailpit API (the worker sends it asynchronously). */
async function invitationLink(to: string): Promise<string> {
  let id = '';
  await expect
    .poll(async () => {
      const res = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`);
      id = ((await res.json()) as { messages: { ID: string }[] }).messages[0]?.ID ?? '';
      return id;
    })
    .not.toBe('');
  const message = (await (await fetch(`${MAILPIT}/api/v1/message/${id}`)).json()) as {
    Text: string;
  };
  return /http:\/\/localhost:3100\/invite\/\S+/.exec(message.Text)![0];
}

test('admin invites, the invitee signs up, and sessions survive access token expiry', async ({
  page,
  browser,
}) => {
  await login(page, admin.email, admin.password, '/admin/users');
  await page.getByLabel('Email de la personne à inviter').fill(user.email);
  await page.getByRole('button', { name: 'Inviter' }).click();
  await expect(page.getByText(`Invitation envoyée à ${user.email}`)).toBeVisible();

  const link = await invitationLink(user.email);

  // The invitee, in a browser of their own.
  const invitee = await (await browser.newContext()).newPage();
  await invitee.goto(link);
  await expect(invitee.getByText(user.email)).toBeVisible();
  await invitee.getByLabel('Ton prénom').fill(user.name);
  await invitee.getByLabel('Identifiant').fill(user.slug);
  await invitee.getByLabel('Mot de passe').fill(user.password);
  await invitee.getByRole('button', { name: 'Créer mon compte' }).click();
  await expect(invitee.getByRole('heading', { name: `Salut ${user.name}.` })).toBeVisible();

  // The link is single use.
  await invitee.goto(link);
  await expect(invitee.getByRole('heading', { name: 'Invitation invalide' })).toBeVisible();

  await invitee.goto('/');
  await invitee.getByRole('button', { name: 'Se déconnecter' }).click();
  await invitee.waitForURL(/\/login/);
  await login(invitee, user.email, user.password);
  await expect(invitee.getByRole('heading', { name: `Salut ${user.name}.` })).toBeVisible();

  // Admin side: let the 5 s access token expire, then load data again. The API answers 401,
  // the client refreshes through the cookie and replays: the page stays signed in.
  await page.waitForTimeout(6_000);
  const refreshed = page.waitForResponse(
    (res) => res.url().endsWith('/api/auth/refresh') && res.status() === 200,
  );
  await page.getByRole('link', { name: 'Mes apps' }).click();
  await page.getByRole('link', { name: 'Utilisateurs' }).click();
  await refreshed;
  await expect(page.getByText(`${user.slug} · ${user.email}`)).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/users$/);

  // Same for the invitee after a reload: no access token in memory, the cookie restores the session.
  await invitee.waitForTimeout(6_000);
  await invitee.reload();
  await expect(invitee.getByRole('heading', { name: `Salut ${user.name}.` })).toBeVisible();
});
