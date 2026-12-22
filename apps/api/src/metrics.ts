import type { NextFunction, Request, Response } from 'express';
import { createServer, type Server } from 'node:http';
import { routePattern } from './tracing';
import { collectDefaultMetrics, Counter, Gauge, Histogram, Registry } from 'prom-client';

/** One registry per process: metrics are module singletons, created once whatever the imports. */
export const registry = new Registry();
collectDefaultMetrics({ register: registry });

const jobLabels = ['queue', 'job', 'template'] as const;

export const jobsCompleted = new Counter({
  name: 'khoster_jobs_completed_total',
  help: 'BullMQ jobs completed, by queue and job name',
  labelNames: jobLabels,
  registers: [registry],
});

/** `final="true"`: the last attempt failed, nothing retries it. Alert on any increase. */
export const jobFailures = new Counter({
  name: 'khoster_job_failures_total',
  help: 'BullMQ job attempts that failed, by queue and job name',
  labelNames: [...jobLabels, 'final'],
  registers: [registry],
});

export const jobDuration = new Histogram({
  name: 'khoster_job_duration_seconds',
  help: 'Duration of a BullMQ job attempt, success or failure',
  labelNames: jobLabels,
  buckets: [0.05, 0.25, 1, 5, 15, 60, 300],
  registers: [registry],
});

/** Filled on each scrape by the worker (MetricsCollector); left empty in the API. */
export const onScrape: { queues?: () => Promise<void>; releases?: () => Promise<void> } = {};

export const queueJobs = new Gauge({
  name: 'khoster_queue_jobs',
  help: 'Jobs in a BullMQ queue, by state',
  labelNames: ['queue', 'state'],
  registers: [registry],
  collect: () => onScrape.queues?.(),
});

export const releasesByStatus = new Gauge({
  name: 'khoster_releases',
  help: 'Releases by status',
  labelNames: ['status'],
  registers: [registry],
  collect: () => onScrape.releases?.(),
});

export const oldestRelease = new Gauge({
  name: 'khoster_release_oldest_seconds',
  help: 'Age of the oldest release in each status (time since its last change)',
  labelNames: ['status'],
  registers: [registry],
  // Same query as khoster_releases: the registry collects every metric at once, one run serves both.
  collect: () => onScrape.releases?.(),
});

/** Time spent in a status, observed when the release leaves it (validation, build, review...). */
export const releasePhaseDuration = new Histogram({
  name: 'khoster_release_phase_duration_seconds',
  help: 'Time a release spent in a status, observed when it leaves it',
  labelNames: ['phase'],
  buckets: [1, 10, 60, 300, 900, 3600, 6 * 3600, 24 * 3600, 7 * 24 * 3600],
  registers: [registry],
});

/** Every failed GitHub call, expected ones (404 on a missing file) included: filter on status. */
export const githubErrors = new Counter({
  name: 'khoster_github_api_errors_total',
  help: 'Failed GitHub API calls, by HTTP status (0: no response)',
  labelNames: ['status'],
  registers: [registry],
});

export const githubRateLimit = new Gauge({
  name: 'khoster_github_rate_limit_remaining',
  help: 'Requests left in the GitHub installation token rate limit window',
  registers: [registry],
});

export const httpDuration = new Histogram({
  name: 'khoster_http_request_duration_seconds',
  help: 'Duration of API requests, by route pattern and status code',
  labelNames: ['method', 'route', 'status'],
  buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 10],
  registers: [registry],
});

/** Express middleware: the route pattern (`/api/apps/:id`), never the raw URL (ids, tokens). */
export function httpMetrics(req: Request, res: Response, next: NextFunction) {
  const end = httpDuration.startTimer();
  res.on('finish', () => {
    const route = routePattern(req) ?? 'unmatched';
    end({ method: req.method, route, status: String(res.statusCode) });
  });
  next();
}

/**
 * Prometheus metrics on a port of their own: the Ingress never routes it, only the ServiceMonitor
 * scrapes it. The worker opens no other port.
 */
export function startMetricsServer(port: number): Server {
  return createServer((req, res) => {
    if (req.method !== 'GET' || req.url !== '/metrics') {
      res.writeHead(404).end();
      return;
    }
    registry.metrics().then(
      (body) => res.writeHead(200, { 'content-type': registry.contentType }).end(body),
      () => res.writeHead(500).end(),
    );
  }).listen(port);
}
