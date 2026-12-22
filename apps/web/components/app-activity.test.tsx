// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppActivityPanel } from './app-activity';

const apiJson = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', async (actual) => ({
  ...(await actual<typeof import('@/lib/api')>()),
  apiJson,
}));

afterEach(cleanup);

const t = 1_797_000_000_000;

describe('AppActivityPanel', () => {
  it('shows the last value of each series, and says when a series has no data yet', async () => {
    apiJson.mockResolvedValue({
      requests: [
        [t, 0.5],
        [t + 60_000, 2],
      ],
      errors: [],
      cpu: [
        [t, 0.004],
        [t + 60_000, 0.012],
      ],
      memory: [
        [t, 20 * 1024 * 1024],
        [t + 60_000, 24 * 1024 * 1024],
      ],
    });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AppActivityPanel appId="a1" />
      </QueryClientProvider>,
    );
    expect(await screen.findByText('120 /min')).toBeTruthy();
    expect(screen.getByText('12 m')).toBeTruthy();
    expect(screen.getByText('24 Mo')).toBeTruthy();
    expect(
      screen.getByRole('img', { name: 'Requêtes : maximum 120 /min sur la période' }),
    ).toBeTruthy();
    expect(screen.getByText('Pas encore de données.')).toBeTruthy();
    expect(apiJson).toHaveBeenLastCalledWith('/api/apps/a1/activity?since=6h');
    await userEvent.selectOptions(screen.getByLabelText('Période'), '7d');
    expect(apiJson).toHaveBeenLastCalledWith('/api/apps/a1/activity?since=7d');
  });
});
