// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuditLog } from './audit-log';

const apiJson = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', async (actual) => ({
  ...(await actual<typeof import('@/lib/api')>()),
  apiJson,
}));

afterEach(cleanup);

const entry = (id: string, action: string) => ({
  id,
  action,
  actor: null,
  targetType: null,
  targetId: null,
  metadata: {},
  ip: null,
  createdAt: '2026-12-21T10:00:00.000Z',
});

describe('AuditLog', () => {
  it('loads the next page with the cursor, and filters on a domain', async () => {
    apiJson.mockImplementation(async (url: string) =>
      url.includes('cursor=')
        ? {
            items: [entry('00000000-0000-7000-8000-000000000001', 'user.invited')],
            nextCursor: null,
          }
        : {
            items: [entry('00000000-0000-7000-8000-000000000002', 'auth.login')],
            nextCursor: '00000000-0000-7000-8000-000000000002',
          },
    );
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AuditLog />
      </QueryClientProvider>,
    );
    expect(await screen.findByText('auth.login')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Plus ancien' }));
    expect(await screen.findByText('user.invited')).toBeTruthy();
    expect(apiJson).toHaveBeenLastCalledWith(
      '/api/audit?cursor=00000000-0000-7000-8000-000000000002',
    );
    expect(screen.queryByRole('button', { name: 'Plus ancien' })).toBeNull();

    await userEvent.selectOptions(screen.getByLabelText('Actions'), 'release');
    expect(apiJson).toHaveBeenLastCalledWith('/api/audit?domain=release');
  });
});
