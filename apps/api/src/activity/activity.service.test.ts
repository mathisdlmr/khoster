import { ServiceUnavailableException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Config } from '../config';
import { ActivityService, activityQueries } from './activity.service';

afterEach(() => vi.unstubAllGlobals());

describe('activityQueries', () => {
  it('pins the tenant namespace, the pods of the app and its Traefik service', () => {
    const q = activityQueries('paule', 'blog', '300s');
    expect(q.cpu).toBe(
      'sum(rate(container_cpu_usage_seconds_total{namespace="tenant-paule", container="app", pod=~"blog-[a-z0-9]+-[a-z0-9]+"}[300s]))',
    );
    // The Service name seen in the homelab Traefik metrics.
    expect(q.requests).toContain('exported_service="tenant-paule-blog-http@kubernetes"');
    expect(q.errors).toContain('code=~"5.."');
  });
});

describe('ActivityService', () => {
  const config = { PROMETHEUS_URL: 'http://prometheus:9090' } as Config;

  it('reads every series over the window, with an empty series when there is no data', async () => {
    const urls: URL[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      const u = new URL(url);
      urls.push(u);
      const result = u.searchParams.get('query')!.includes('code=~')
        ? []
        : [{ values: [[1766311200, '0.25']] }];
      return new Response(JSON.stringify({ data: { result } }));
    });
    const activity = await new ActivityService(config).read('paule', 'blog', { since: '24h' });
    expect(activity).toEqual({
      cpu: [[1766311200000, 0.25]],
      memory: [[1766311200000, 0.25]],
      requests: [[1766311200000, 0.25]],
      errors: [],
    });
    expect(urls).toHaveLength(4);
    const { searchParams } = urls[0]!;
    expect(Number(searchParams.get('end')) - Number(searchParams.get('start'))).toBe(86_400);
    expect(searchParams.get('step')).toBe('720');
    expect(searchParams.get('query')).toContain('[1440s]');
  });

  it('gives one daily average per point over 7 days', async () => {
    const urls: URL[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      urls.push(new URL(url));
      return new Response(JSON.stringify({ data: { result: [] } }));
    });
    await new ActivityService(config).read('paule', 'blog', { since: '7d' });
    for (const { searchParams } of urls) {
      expect(searchParams.get('step')).toBe('86400');
      expect(searchParams.get('query')).toMatch(/\[86400s:?\]/);
    }
  });

  it('answers 503 when Prometheus is off or fails', async () => {
    await expect(new ActivityService({} as Config).read('p', 'b', { since: '1h' })).rejects.toThrow(
      ServiceUnavailableException,
    );
    vi.stubGlobal('fetch', async () => new Response('down', { status: 500 }));
    await expect(new ActivityService(config).read('p', 'b', { since: '1h' })).rejects.toThrow(
      ServiceUnavailableException,
    );
  });
});
