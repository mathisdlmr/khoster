// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { QuotaForm } from './quota-form';

const apiJson = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', async (actual) => ({
  ...(await actual<typeof import('@/lib/api')>()),
  apiJson,
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
afterEach(cleanup);

it('refuses a quota too small for its apps, then sends a valid one', async () => {
  apiJson.mockResolvedValue({});
  render(
    <QueryClientProvider client={new QueryClient()}>
      <QuotaForm
        userId="u1"
        quota={{ maxApps: 4, requestsCpuMillis: 250, requestsMemoryMi: 640, limitsMemoryMi: 1280 }}
      />
    </QueryClientProvider>,
  );
  const apps = screen.getByLabelText('Apps au maximum');
  await userEvent.clear(apps);
  await userEvent.type(apps, '6');
  await userEvent.click(screen.getByRole('button', { name: 'Enregistrer le quota' }));
  expect(screen.getByText(/au moins 350 mCPU/)).toBeTruthy();
  expect(apiJson).not.toHaveBeenCalled();

  const cpuField = screen.getByLabelText('CPU réservé (mCPU)');
  await userEvent.clear(cpuField);
  await userEvent.type(cpuField, '400');
  for (const [label, value] of [
    ['Mémoire réservée (Mo)', '1024'],
    ['Mémoire maximale (Mo)', '2048'],
  ] as const) {
    await userEvent.clear(screen.getByLabelText(label));
    await userEvent.type(screen.getByLabelText(label), value);
  }
  await userEvent.click(screen.getByRole('button', { name: 'Enregistrer le quota' }));
  expect(apiJson).toHaveBeenCalledWith('/api/users/u1/quota', {
    method: 'PUT',
    json: { maxApps: 6, requestsCpuMillis: 400, requestsMemoryMi: 1024, limitsMemoryMi: 2048 },
  });
});
