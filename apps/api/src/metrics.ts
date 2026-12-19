import { createServer, type Server } from 'node:http';
import { collectDefaultMetrics, Registry } from 'prom-client';

/**
 * Prometheus metrics on a port of their own: the Ingress never routes it, only the ServiceMonitor
 * scrapes it. The worker opens no other port. Process metrics only for now (dashboards are M7).
 */
export function startMetricsServer(port: number): Server {
  const registry = new Registry();
  collectDefaultMetrics({ register: registry });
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
