/**
 * OpenTelemetry, imported first by main.ts and worker.ts: instrumentations patch a module when it
 * is required, so this runs before Nest, Express, pg or ioredis are loaded. Reads process.env
 * directly for that reason (config.ts still declares the variables). Off without an endpoint.
 */
import { context, propagation, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { W3CTraceContextPropagator } from '@opentelemetry/core';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-proto';
import { registerInstrumentations } from '@opentelemetry/instrumentation';
import { HttpInstrumentation } from '@opentelemetry/instrumentation-http';
import { IORedisInstrumentation } from '@opentelemetry/instrumentation-ioredis';
import { PgInstrumentation } from '@opentelemetry/instrumentation-pg';
import { PinoInstrumentation } from '@opentelemetry/instrumentation-pino';
import { UndiciInstrumentation } from '@opentelemetry/instrumentation-undici';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { BatchSpanProcessor, TracerProvider } from '@opentelemetry/sdk-trace';
import { ATTR_SERVICE_NAME } from '@opentelemetry/semantic-conventions';

/** Probes and scrapes every few seconds: noise, not traces. */
export const ignoredPaths = (url = '') => url.startsWith('/api/health') || url === '/metrics';

/** The Express route pattern (`/api/apps/:id`) of a handled request, never its raw URL. */
export function routePattern(req: object): string | undefined {
  return (req as { route?: { path?: unknown } }).route?.path as string | undefined;
}

export function startTracing(service: string): void {
  const endpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
  if (!endpoint) return;
  // ponytail: no flush on shutdown, the last 5 s of spans of a stopping pod are lost.
  trace.setGlobalTracerProvider(
    new TracerProvider({
      resource: resourceFromAttributes({ [ATTR_SERVICE_NAME]: service }),
      // OTLP over HTTP (port 4318): the exporter appends /v1/traces to the endpoint.
      spanProcessors: [
        new BatchSpanProcessor({ exporter: new OTLPTraceExporter({ timeoutMillis: 10_000 }) }),
      ],
    }),
  );
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  propagation.setGlobalPropagator(new W3CTraceContextPropagator());
  registerInstrumentations({
    instrumentations: [
      // Nest 12 and its Express are ES modules, out of reach of the require hooks of the Express
      // and Nest instrumentations: the HTTP span gets the route pattern from Express instead.
      new HttpInstrumentation({
        ignoreIncomingRequestHook: (req) => ignoredPaths(req.url),
        applyCustomAttributesOnSpan: (span, req) => {
          const route = routePattern(req);
          if (route === undefined || !('method' in req)) return;
          span.setAttribute('http.route', route);
          span.updateName(`${req.method} ${route}`);
        },
      }),
      new PgInstrumentation(),
      // The command only: rate limit keys hold emails and IPs.
      new IORedisInstrumentation({ dbStatementSerializer: (command) => command }),
      new UndiciInstrumentation(), // fetch: GitHub, Infisical, Loki, ArgoCD
      // traceId in every log line: Grafana jumps from a Loki line to its trace in Tempo.
      new PinoInstrumentation({
        logKeys: { traceId: 'traceId', spanId: 'spanId', traceFlags: 'traceFlags' },
      }),
    ],
  });
}
