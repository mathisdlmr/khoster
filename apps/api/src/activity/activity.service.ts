import type { AppActivity, AppActivityQuery } from '@khoster/contracts';
import { Inject, Injectable, Logger, Module, ServiceUnavailableException } from '@nestjs/common';
import { CONFIG, type Config } from '../config';

const REQUEST_TIMEOUT_MS = 10_000;
const WINDOW_S = { '1h': 3600, '6h': 6 * 3600, '24h': 86_400, '7d': 7 * 86_400 };
const POINTS = 120;
/** Over 7 days, one point a day: each is the average of its day. */
const DAY_S = 86_400;

/**
 * The PromQL the API sends for one app (spec 05: nothing comes from the client). Pods are
 * `<app>-<replicaset hash>-<suffix>`, as for the logs; Traefik names the Service
 * `<namespace>-<service>-<port>@kubernetes`: a user slug has no dash, so the name is unambiguous.
 * Slugs are [a-z0-9-]: nothing to escape.
 */
export function activityQueries(tenant: string, app: string, rateWindow: string) {
  const pods = `namespace="tenant-${tenant}", container="app", pod=~"${app}-[a-z0-9]+-[a-z0-9]+"`;
  const service = `exported_service="tenant-${tenant}-${app}-http@kubernetes"`;
  return {
    cpu: `sum(rate(container_cpu_usage_seconds_total{${pods}}[${rateWindow}]))`,
    // Averaged like the rates: one daily point is the mean of the day, not a sample at midnight.
    memory: `avg_over_time(sum(container_memory_working_set_bytes{${pods}})[${rateWindow}:])`,
    requests: `sum(rate(traefik_service_requests_total{${service}}[${rateWindow}]))`,
    errors: `sum(rate(traefik_service_requests_total{${service}, code=~"5.."}[${rateWindow}]))`,
  };
}

interface PromVector {
  data: { result: { metric: Record<string, string>; value: [number, string] }[] };
}

interface PromMatrix {
  data: { result: { values: [number, string][] }[] };
}

@Injectable()
export class ActivityService {
  private readonly logger = new Logger(ActivityService.name);

  constructor(@Inject(CONFIG) private readonly config: Config) {}

  /** One instant query; undefined when Prometheus is off or fails (logged), the caller shows less. */
  async instant(
    query: string,
  ): Promise<{ labels: Record<string, string>; value: number }[] | undefined> {
    const { PROMETHEUS_URL } = this.config;
    if (!PROMETHEUS_URL) return undefined;
    try {
      const res = await fetch(`${PROMETHEUS_URL}/api/v1/query?${new URLSearchParams({ query })}`, {
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`Prometheus answered HTTP ${res.status}`);
      const body = (await res.json()) as PromVector;
      return body.data.result.map(({ metric, value }) => ({
        labels: metric,
        value: Number(value[1]),
      }));
    } catch (err) {
      this.logger.warn({ err, query }, 'Prometheus instant query failed');
      return undefined;
    }
  }

  /** 503 when Prometheus is off or fails: the panel says so, nothing else breaks. */
  async read(tenant: string, app: string, { since }: AppActivityQuery): Promise<AppActivity> {
    const { PROMETHEUS_URL } = this.config;
    if (!PROMETHEUS_URL) throw new ServiceUnavailableException();
    const window = WINDOW_S[since];
    const daily = since === '7d';
    const step = daily ? DAY_S : window / POINTS;
    // A rate over less than two scrapes (30 s) has no value: never under 5 min. A daily point
    // averages exactly its day.
    const rateWindow = `${daily ? DAY_S : Math.max(300, 2 * step)}s`;
    const end = Math.floor(Date.now() / 1000);
    const queries = activityQueries(tenant, app, rateWindow);
    try {
      const entries = await Promise.all(
        Object.entries(queries).map(async ([name, query]) => {
          const params = new URLSearchParams({
            query,
            start: String(end - window),
            end: String(end),
            step: String(step),
          });
          const res = await fetch(`${PROMETHEUS_URL}/api/v1/query_range?${params}`, {
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
          });
          if (!res.ok) throw new Error(`Prometheus answered HTTP ${res.status}`);
          const body = (await res.json()) as PromMatrix;
          // A sum() gives one series, or none when the app has no pod or no traffic yet.
          const values = body.data.result[0]?.values ?? [];
          return [name, values.map(([t, v]) => [t * 1000, Number(v)] as [number, number])];
        }),
      );
      return Object.fromEntries(entries) as AppActivity;
    } catch (err) {
      this.logger.error({ err, tenant, app }, `Could not read the activity of ${tenant}/${app}`);
      throw new ServiceUnavailableException();
    }
  }
}

@Module({ providers: [ActivityService], exports: [ActivityService] })
export class ActivityModule {}
