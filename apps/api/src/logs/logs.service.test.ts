import { ServiceUnavailableException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Config } from '../config';
import { LogsService, logQuery } from './logs.service';

afterEach(() => vi.unstubAllGlobals());

/** The pod matcher of the query, anchored like Loki's regexes. */
const podMatcher = (app: string) =>
  new RegExp(`^${/pod=~"([^"]+)"/.exec(logQuery('t', app))![1]}$`);

describe('logQuery', () => {
  it('drops the kubelet probes on demand', () => {
    expect(logQuery('paule', 'blog', 'hide')).toBe(`${logQuery('paule', 'blog')} != "kube-probe/"`);
  });

  it('pins the tenant namespace and the container', () => {
    expect(logQuery('paule', 'blog')).toBe(
      '{namespace="tenant-paule", container="app", pod=~"blog-[a-z0-9]+-[a-z0-9]+"}',
    );
  });

  it('matches the pods of the app only, not those of an app whose name starts the same', () => {
    // Pod names seen in the homelab Loki.
    expect(podMatcher('test').test('test-7554c455c5-f2pzx')).toBe(true);
    expect(podMatcher('test').test('test-react-7c6cbfb84-l7tcf')).toBe(false);
    expect(podMatcher('test-react').test('test-react-7c6cbfb84-l7tcf')).toBe(true);
  });
});

describe('LogsService', () => {
  const loki = { LOKI_URL: 'http://loki:3100' } as Config;
  const answer = (result: unknown) => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      calls.push(url);
      return new Response(JSON.stringify({ data: { result } }));
    });
    return calls;
  };

  it('merges the streams, most recent first, within the limit', async () => {
    const calls = answer([
      {
        stream: { pod: 'blog-a1-b1' },
        values: [
          ['1766311200000000000', 'second'],
          ['1766311100000000000', 'first'],
        ],
      },
      { stream: { pod: 'blog-a2-b2' }, values: [['1766311300000000000', 'third']] },
    ]);
    const lines = await new LogsService(loki).read('paule', 'blog', {
      since: '1h',
      limit: 2,
      probes: 'show',
    });
    expect(lines).toEqual([
      { at: '2025-12-21T10:01:40.000Z', pod: 'blog-a2-b2', line: 'third' },
      { at: '2025-12-21T10:00:00.000Z', pod: 'blog-a1-b1', line: 'second' },
    ]);
    const params = new URL(calls[0]!).searchParams;
    expect(params.get('query')).toBe(logQuery('paule', 'blog'));
    expect(params.get('direction')).toBe('backward');
    expect(params.get('limit')).toBe('2');
  });

  it('cuts very long lines', async () => {
    answer([{ stream: { pod: 'p' }, values: [['1', 'x'.repeat(5000)]] }]);
    const [line] = await new LogsService(loki).read('paule', 'blog', {
      since: '15m',
      limit: 10,
      probes: 'show',
    });
    expect(line!.line).toHaveLength(4097);
  });

  it('answers 503 when Loki is off or failing', async () => {
    await expect(
      new LogsService({} as Config).read('paule', 'blog', {
        since: '1h',
        limit: 1,
        probes: 'show',
      }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    vi.stubGlobal('fetch', async () => new Response('', { status: 500 }));
    await expect(
      new LogsService(loki).read('paule', 'blog', { since: '1h', limit: 1, probes: 'show' }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
