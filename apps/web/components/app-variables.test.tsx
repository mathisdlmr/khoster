// @vitest-environment jsdom
import type { App } from '@khoster/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AppVariables } from './app-variables';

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
  runtimeEnv: { API_URL: 'https://api.example' },
  secretKeys: [],
  owner: { id: '01a29480-0000-7000-8000-000000000003', slug: 'paule' },
  currentReleaseId: '01a29480-0000-7000-8000-000000000004',
  latestRelease: null,
  createdAt: '2026-12-20T10:00:00.000Z',
  updatedAt: '2026-12-20T10:00:00.000Z',
};

beforeEach(() => {
  apiJson.mockReset();
  apiJson.mockResolvedValue(app);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AppVariables app={app} />
    </QueryClientProvider>,
  );
});
afterEach(cleanup);

it('shows the values, edits one in place and deletes another', async () => {
  expect(screen.getByText('https://api.example')).toBeTruthy();
  expect(screen.getByText(/redémarre avec elles/)).toBeTruthy();
  await userEvent.click(screen.getByLabelText('Modifier la variable API_URL'));
  const value = screen.getByLabelText('Valeur');
  expect(value).toHaveProperty('value', 'https://api.example');
  await userEvent.clear(value);
  await userEvent.type(value, 'https://v2.example');
  await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la variable' }));
  expect(apiJson).toHaveBeenCalledWith(`/api/apps/${app.id}/variables/API_URL`, {
    method: 'PUT',
    json: { value: 'https://v2.example' },
  });
  await userEvent.click(screen.getByLabelText('Supprimer la variable API_URL'));
  expect(apiJson).toHaveBeenLastCalledWith(`/api/apps/${app.id}/variables/API_URL`, {
    method: 'DELETE',
  });
});

it('refuses a reserved name before sending', async () => {
  await userEvent.type(screen.getByLabelText('Nom'), 'PATH');
  await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la variable' }));
  expect(screen.getByText(/Noms réservés/)).toBeTruthy();
  expect(apiJson).not.toHaveBeenCalled();
});
