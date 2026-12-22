// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppLogs } from './app-logs';

const apiJson = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', async (actual) => ({
  ...(await actual<typeof import('@/lib/api')>()),
  apiJson,
}));

afterEach(cleanup);

describe('AppLogs', () => {
  it('shows the lines of the chosen window', async () => {
    apiJson.mockResolvedValue([{ at: '2026-12-21T10:00:00.000Z', pod: 'p', line: 'GET / 200' }]);
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AppLogs appId="a1" />
      </QueryClientProvider>,
    );
    expect(await screen.findByText('GET / 200')).toBeTruthy();
    expect(apiJson).toHaveBeenLastCalledWith('/api/apps/a1/logs?since=1h&probes=hide');
    await userEvent.selectOptions(screen.getByLabelText('Période'), '6h');
    expect(apiJson).toHaveBeenLastCalledWith('/api/apps/a1/logs?since=6h&probes=hide');
    await userEvent.click(screen.getByLabelText('Masquer les sondes kube-probe'));
    expect(apiJson).toHaveBeenLastCalledWith('/api/apps/a1/logs?since=6h&probes=show');
  });
});
