import { execFileSync } from 'node:child_process';
import { expect, test } from '@playwright/test';

// Unique per run: the e2e test shares the dev database (and Garage) of docker compose.
const run = Date.now().toString(36);
const email = `e2e-apps-${run}@example.com`;
let password = '';

test.beforeAll(() => {
  const out = execFileSync(
    'node',
    [
      '--env-file=../../.env.example',
      'dist/cli.js',
      'create-admin',
      '--email',
      email,
      '--slug',
      `p${run}`,
      '--name',
      'Paule',
    ],
    { cwd: '../api', encoding: 'utf8' },
  );
  password = /shown only once: (\S+)/.exec(out)![1]!;
});

test('creates an app, uploads a zip and follows the release until the verdict', async ({
  page,
}) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Mot de passe').fill(password);
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page.getByText("Aucune app pour l'instant")).toBeVisible();

  await page.getByRole('link', { name: 'Nouvelle app' }).click();
  await page.getByLabel('Nom').fill('Mon Portfolio !');
  // The address follows the name until it is edited.
  await expect(page.getByLabel('Adresse')).toHaveValue('mon-portfolio');
  await expect(page.getByText(`Ton site sera sur mon-portfolio-p${run}.mdlmr.fr`)).toBeVisible();
  await page.getByText('React', { exact: true }).click();
  await expect(page.getByLabel('Dossier de sortie du build (facultatif)')).toBeVisible();
  await page.getByRole('button', { name: 'Ajouter une variable' }).click();
  await page.getByLabel('Variables de build : nom 1').fill('not valid');
  await page.getByRole('button', { name: "Créer l'app" }).click();
  await expect(page.getByText('Majuscules, chiffres et _')).toBeVisible();
  await page.getByLabel('Variables de build : nom 1').fill('VITE_GREETING');
  await page.getByLabel('Variables de build : valeur 1').fill('Salut');
  await page.getByRole('button', { name: "Créer l'app" }).click();

  await expect(page.getByRole('heading', { name: 'Mon Portfolio !' })).toBeVisible();
  await expect(page.getByText('Pas encore de release')).toBeVisible();

  // Not a zip, under a .zip name: accepted by the API, refused by the worker.
  await page.getByLabel(/Lâche ton zip ici/).setInputFiles({
    name: 'site.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from('definitely not a zip'),
  });
  await expect(page.getByText('Le zip a bien été chargé')).toBeVisible();
  await page.getByRole('button', { name: 'Mettre en ligne' }).click();
  await expect(page.getByText('Zip reçu : release v1 en route')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Release v1' })).toBeVisible();
  // The page polls every 5 s until the worker gives its verdict.
  await expect(page.getByText("Ce fichier n'est pas un zip valide.")).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByText('Zip refusé').first()).toBeVisible();

  // A second zip: the history lists both, and follows v2 to its verdict without a reload.
  await page.getByLabel(/Lâche ton zip ici/).setInputFiles({
    name: 'site.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from('still not a zip'),
  });
  await page.getByRole('button', { name: 'Mettre en ligne' }).click();
  await expect(page.getByRole('heading', { name: 'Release v2' })).toBeVisible();
  const history = page.getByRole('heading', { name: 'Historique' }).locator('..');
  await expect(history.getByRole('listitem').filter({ hasText: 'v2' })).toContainText(
    'Zip refusé',
    {
      timeout: 30_000,
    },
  );
  await expect(history.getByRole('listitem').filter({ hasText: 'v1' })).toContainText('Zip refusé');

  await page.getByRole('link', { name: 'Mes apps' }).first().click();
  await expect(page.getByRole('link', { name: 'Mon Portfolio !' })).toBeVisible();
  await expect(page.getByText('1 app en échec à corriger')).toBeVisible();
});
