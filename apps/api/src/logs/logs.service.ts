import type { AppLogsQuery, LogLine } from '@khoster/contracts';
import { Inject, Injectable, Logger, Module, ServiceUnavailableException } from '@nestjs/common';
import { CONFIG, type Config } from '../config';

const REQUEST_TIMEOUT_MS = 10_000;
const MAX_LINE = 4096;
const WINDOW_MS = { '15m': 15 * 60_000, '1h': 3_600_000, '6h': 6 * 3_600_000, '24h': 86_400_000 };

/**
 * The query the API sends for one app (spec 05: nothing comes from the client). Pods of the app
 * are `<app>-<replicaset hash>-<suffix>`; both generated parts have no dash, so `blog` never
 * matches the pods of `blog-v2`. Slugs are [a-z0-9-]: nothing to escape.
 */
export function logQuery(tenant: string, app: string, probes: 'hide' | 'show' = 'show'): string {
  const selector = `{namespace="tenant-${tenant}", container="app", pod=~"${app}-[a-z0-9]+-[a-z0-9]+"}`;
  return probes === 'hide' ? `${selector} != "kube-probe/"` : selector;
}

interface LokiStreams {
  data: { result: { stream: { pod?: string }; values: [string, string][] }[] };
}

@Injectable()
export class LogsService {
  private readonly logger = new Logger(LogsService.name);

  constructor(@Inject(CONFIG) private readonly config: Config) {}

  /** Most recent first. 503 when Loki is off or fails: the page says so, nothing else breaks. */
  async read(
    tenant: string,
    app: string,
    { since, limit, probes }: AppLogsQuery,
  ): Promise<LogLine[]> {
    const { LOKI_URL } = this.config;
    if (!LOKI_URL) throw new ServiceUnavailableException();
    const end = Date.now();
    const params = new URLSearchParams({
      query: logQuery(tenant, app, probes),
      start: `${(end - WINDOW_MS[since]) * 1_000_000}`,
      end: `${end * 1_000_000}`,
      limit: String(limit),
      direction: 'backward',
    });
    let body: LokiStreams;
    try {
      const res = await fetch(`${LOKI_URL}/loki/api/v1/query_range?${params}`, {
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`Loki answered HTTP ${res.status}`);
      body = (await res.json()) as LokiStreams;
    } catch (err) {
      this.logger.error({ err, tenant, app }, `Could not read the logs of ${tenant}/${app}`);
      throw new ServiceUnavailableException();
    }
    return body.data.result
      .flatMap(({ stream, values }) =>
        values.map(([ns, line]) => ({ ns: BigInt(ns), pod: stream.pod ?? '', line })),
      )
      .sort((a, b) => (a.ns < b.ns ? 1 : a.ns > b.ns ? -1 : 0))
      .slice(0, limit)
      .map(({ ns, pod, line }) => ({
        at: new Date(Number(ns / 1_000_000n)).toISOString(),
        pod,
        line: line.length > MAX_LINE ? `${line.slice(0, MAX_LINE)}…` : line,
      }));
  }
}

@Module({ providers: [LogsService], exports: [LogsService] })
export class LogsModule {}
