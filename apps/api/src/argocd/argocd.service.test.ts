import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Config } from '../config';
import { ArgoCdService } from './argocd.service';

afterEach(() => vi.unstubAllGlobals());

describe('ArgoCdService.refreshTenant', () => {
  it('asks for a normal refresh of the tenant Application, with the token', async () => {
    const fetch = vi.fn(async () => new Response('{}'));
    vi.stubGlobal('fetch', fetch);
    const argocd = new ArgoCdService({
      ARGOCD_URL: 'http://argocd-server.argocd.svc',
      ARGOCD_TOKEN: 'tok',
    } as Config);
    await argocd.refreshTenant('paule');
    expect(fetch).toHaveBeenCalledWith(
      'http://argocd-server.argocd.svc/api/v1/applications/tenant-paule?refresh=normal',
      expect.objectContaining({ headers: { Authorization: 'Bearer tok' } }),
    );
  });

  it('never fails the caller: a refused or unreachable ArgoCD only delays the sync', async () => {
    const argocd = new ArgoCdService({ ARGOCD_URL: 'http://argocd' } as Config);
    vi.stubGlobal('fetch', async () => new Response('', { status: 403 }));
    await expect(argocd.refreshTenant('paule')).resolves.toBeUndefined();
    vi.stubGlobal('fetch', async () => Promise.reject(new Error('ECONNREFUSED')));
    await expect(argocd.refreshTenant('paule')).resolves.toBeUndefined();
  });

  it('does nothing without ARGOCD_URL (dev, tests)', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    await new ArgoCdService({} as Config).refreshTenant('paule');
    expect(fetch).not.toHaveBeenCalled();
  });
});
