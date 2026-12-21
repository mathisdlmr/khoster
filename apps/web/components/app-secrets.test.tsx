// @vitest-environment jsdom
import type { App } from '@khoster/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppSecrets } from './app-secrets';

const apiJson = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', async (actual) => ({
  ...(await actual<typeof import('@/lib/api')>()),
  apiJson,
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const app: App = {
  id: '01a29480-0000-7000-8000-000000000002',
  slug: 'blog',
  name: 'Blog',
  type: 'NEXTJS',
  hostname: 'blog-paule.mdlmr.fr',
  url: 'https://blog-paule.mdlmr.fr',
  outputDir: null,
  buildEnv: {},
  runtimeEnv: {},
  secretKeys: ['DB_PASSWORD'],
  owner: { id: '01a29480-0000-7000-8000-000000000003', slug: 'paule' },
  currentReleaseId: null,
  latestRelease: null,
  createdAt: '2026-12-20T10:00:00.000Z',
  updatedAt: '2026-12-20T10:00:00.000Z',
};

beforeEach(() => {
  apiJson.mockReset();
  apiJson.mockResolvedValue(app);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AppSecrets app={app} />
    </QueryClientProvider>,
  );
});
afterEach(cleanup);

describe('AppSecrets', () => {
  it('shows the names only', () => {
    expect(screen.getByText('DB_PASSWORD')).toBeTruthy();
    expect(screen.getByLabelText('Valeur')).toHaveProperty('type', 'password');
  });

  it('sends a new secret, and refuses a reserved name or an empty value first', async () => {
    const save = screen.getByRole('button', { name: 'Enregistrer le secret' });
    await userEvent.type(screen.getByLabelText('Nom'), 'PATH');
    await userEvent.click(save);
    expect(screen.getByText(/Noms réservés/)).toBeTruthy();
    expect(screen.getByText('La valeur est vide.')).toBeTruthy();
    expect(apiJson).not.toHaveBeenCalled();

    await userEvent.clear(screen.getByLabelText('Nom'));
    await userEvent.type(screen.getByLabelText('Nom'), 'API_TOKEN');
    await userEvent.type(screen.getByLabelText('Valeur'), 't0ken');
    await userEvent.click(save);
    expect(apiJson).toHaveBeenCalledWith(`/api/apps/${app.id}/secrets/API_TOKEN`, {
      method: 'PUT',
      json: { value: 't0ken' },
    });
  });

  it('deletes a secret', async () => {
    await userEvent.click(screen.getByRole('button', { name: 'Supprimer le secret DB_PASSWORD' }));
    expect(apiJson).toHaveBeenCalledWith(`/api/apps/${app.id}/secrets/DB_PASSWORD`, {
      method: 'DELETE',
    });
  });
});
