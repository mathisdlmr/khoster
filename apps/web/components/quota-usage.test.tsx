// @vitest-environment jsdom
import type { QuotaUsage } from '@khoster/contracts';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { QuotaUsagePanel } from './quota-usage';

afterEach(cleanup);

const usage: QuotaUsage = {
  quota: { maxApps: 4, requestsCpuMillis: 250, requestsMemoryMi: 640, limitsMemoryMi: 1280 },
  apps: 2,
  used: { requestsCpuMillis: 100, requestsMemoryMi: 256, limitsMemoryMi: 512 },
  usage: [
    {
      id: '01a29480-0000-7000-8000-000000000001',
      slug: 'blog',
      name: 'Blog',
      cpuMillis: 0.2,
      memoryMi: 64,
    },
    {
      id: '01a29480-0000-7000-8000-000000000002',
      slug: 'new',
      name: 'New',
      cpuMillis: null,
      memoryMi: null,
    },
  ],
};

it('writes out the quota, what is reserved, and each app against its own reservation', () => {
  render(<QuotaUsagePanel usage={usage} />);
  expect(screen.getByRole('meter', { name: 'Apps' }).getAttribute('aria-valuetext')).toBe('2 / 4');
  expect(screen.getByText('100 / 250 mCPU')).toBeTruthy();
  expect(screen.getByText('200 µCPU (0 %)')).toBeTruthy();
  expect(screen.getByText('64 Mo (50 %)')).toBeTruthy();
  expect(screen.getAllByText('—')).toHaveLength(2);
});

it('keeps the quota when the consumption is not available', () => {
  render(<QuotaUsagePanel usage={{ ...usage, used: null, usage: null }} />);
  expect(screen.getByText('2 / 4')).toBeTruthy();
  expect(screen.getByText(/pas disponible/)).toBeTruthy();
});
