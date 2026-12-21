// @vitest-environment jsdom
import type { PendingRelease } from '@khoster/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReviewQueue } from './review-queue';

const apiJson = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', async (actual) => ({
  ...(await actual<typeof import('@/lib/api')>()),
  apiJson,
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const pending: PendingRelease = {
  id: '01a29480-0000-7000-8000-000000000001',
  appId: '01a29480-0000-7000-8000-000000000002',
  number: 3,
  status: 'AWAITING_APPROVAL',
  archiveSize: 2 * 1024 * 1024,
  removedFiles: [{ path: '.env', files: 1 }],
  prUrl: 'https://github.com/acme/khoster-builds/pull/7',
  buildRunUrl: 'https://github.com/acme/khoster-builds/actions/runs/42',
  imageRef: 'ghcr.io/acme/khoster-apps/paule-site',
  imageDigest: `sha256:${'a'.repeat(64)}`,
  failureReason: null,
  reviewComment: null,
  rollbackOf: null,
  createdAt: '2026-12-20T10:00:00.000Z',
  updatedAt: '2026-12-20T10:05:00.000Z',
  app: {
    id: '01a29480-0000-7000-8000-000000000002',
    slug: 'site',
    name: 'Recettes',
    type: 'NEXTJS',
    hostname: 'site-paule.mdlmr.fr',
    url: 'https://site-paule.mdlmr.fr',
    outputDir: null,
    buildEnv: { NEXT_PUBLIC_TITLE: 'Recettes' },
    runtimeEnv: { API_URL: 'https://api.example' },
    secretKeys: [],
    owner: { id: '01a29480-0000-7000-8000-000000000003', slug: 'paule' },
    currentReleaseId: null,
    latestRelease: null,
    createdAt: '2026-12-20T10:00:00.000Z',
    updatedAt: '2026-12-20T10:00:00.000Z',
  },
};

function renderQueue() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ReviewQueue />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  apiJson.mockReset();
  apiJson.mockImplementation(async (path: string) =>
    path === '/api/releases/pending' ? [pending] : { ...pending, status: 'APPROVED' },
  );
});
afterEach(cleanup);

describe('ReviewQueue', () => {
  it('shows what the admin needs to decide: diff, run, image, removed files, variables', async () => {
    renderQueue();
    const card = await screen.findByRole('article', { name: 'Recettes v3' });
    expect(within(card).getByRole('link', { name: /Voir le diff/ })).toHaveProperty(
      'href',
      'https://github.com/acme/khoster-builds/pull/7/files',
    );
    expect(within(card).getByRole('link', { name: /Voir le run CI/ })).toHaveProperty(
      'href',
      pending.buildRunUrl,
    );
    expect(within(card).getByText(pending.imageDigest!)).toBeTruthy();
    expect(within(card).getByText('.env')).toBeTruthy();
    expect(within(card).getByText(/NEXT_PUBLIC_TITLE=/)).toBeTruthy();
    expect(within(card).getByText(/API_URL=/)).toBeTruthy();
    expect(within(card).getByText(/Next\.js · paule/)).toBeTruthy();
  });

  it('approves a release', async () => {
    renderQueue();
    await userEvent.click(await screen.findByRole('button', { name: /Approuver/ }));
    expect(apiJson).toHaveBeenCalledWith(`/api/releases/${pending.id}/approve`, {
      method: 'POST',
    });
  });

  it('asks for a reason before rejecting, then sends it', async () => {
    renderQueue();
    await userEvent.click(await screen.findByRole('button', { name: /Refuser…/ }));
    const reject = screen.getByRole('button', { name: 'Refuser' });

    await userEvent.click(reject); // empty: refused on the spot
    expect(screen.getByText('Explique pourquoi la release est refusée.')).toBeTruthy();
    expect(apiJson).not.toHaveBeenCalledWith(expect.stringContaining('/reject'), expect.anything());

    await userEvent.type(screen.getByLabelText(/Motif du refus/), '  Page blanche.  ');
    await userEvent.click(reject);
    expect(apiJson).toHaveBeenCalledWith(`/api/releases/${pending.id}/reject`, {
      method: 'POST',
      json: { comment: 'Page blanche.' },
    });
  });

  it('says when there is nothing to review', async () => {
    apiJson.mockResolvedValue([]);
    renderQueue();
    expect(await screen.findByText('Rien à relire pour l’instant.')).toBeTruthy();
  });
});
