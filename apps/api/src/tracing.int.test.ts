import { context, propagation, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { W3CTraceContextPropagator } from '@opentelemetry/core';
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
  TracerProvider,
} from '@opentelemetry/sdk-trace';
import { RedisContainer, type StartedRedisContainer } from '@testcontainers/redis';
import { Queue, Worker } from 'bullmq';
import { BullMQOtel } from 'bullmq-otel';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { redisConnection } from './queue';
import { RECONCILE_JOB } from './releases/releases.queue';
import { ignoredPaths, routePattern } from './tracing';

let redis: StartedRedisContainer;
const exporter = new InMemorySpanExporter();

beforeAll(async () => {
  redis = await new RedisContainer('redis:8').start();
  trace.setGlobalTracerProvider(
    new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter })] }),
  );
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  propagation.setGlobalPropagator(new W3CTraceContextPropagator());
}, 120_000);

afterAll(async () => {
  trace.disable();
  context.disable();
  propagation.disable();
  await redis?.stop();
});

it('continues the trace of the request that queued a job in the worker that runs it', async () => {
  const options = {
    connection: redisConnection(redis.getConnectionUrl()),
    telemetry: new BullMQOtel({ tracerName: 'khoster' }),
  };
  const queue = new Queue('traced', options);
  let seenTraceId: string | undefined;
  const worker = new Worker(
    'traced',
    async () => {
      seenTraceId = trace.getActiveSpan()?.spanContext().traceId;
    },
    options,
  );
  const request = trace.getTracer('test').startSpan('POST /api/apps/:id/releases');
  await context.with(trace.setSpan(context.active(), request), () =>
    queue.add('process-upload', {}),
  );
  request.end();

  await new Promise<void>((resolve) => worker.once('completed', () => resolve()));
  expect(seenTraceId).toBe(request.spanContext().traceId);
  await worker.close();
  await queue.close();
});

it('starts a new trace on each run of a scheduled job, even one planned before the fix', async () => {
  const options = {
    connection: redisConnection(redis.getConnectionUrl()),
    telemetry: new BullMQOtel({ tracerName: 'khoster' }),
  };
  const queue = new Queue('scheduled', options);
  const before = { ...RECONCILE_JOB.opts, telemetry: undefined };
  await queue.upsertJobScheduler('tick', { every: 200 }, { ...RECONCILE_JOB, opts: before });
  await queue.upsertJobScheduler('tick', { every: 200 }, RECONCILE_JOB);

  const traceIds: (string | undefined)[] = [];
  const worker = new Worker(
    'scheduled',
    async () => {
      traceIds.push(trace.getActiveSpan()?.spanContext().traceId);
    },
    options,
  );
  await vi.waitFor(() => expect(traceIds.length).toBeGreaterThanOrEqual(5), 10_000);
  await worker.close();
  await queue.close();
  expect(traceIds).not.toContain(undefined);
  expect(new Set(traceIds).size).toBe(traceIds.length);
});

it('leaves probes and scrapes out of the traces', () => {
  expect(ignoredPaths('/api/health/ready')).toBe(true);
  expect(ignoredPaths('/metrics')).toBe(true);
  expect(ignoredPaths('/api/apps')).toBe(false);
});

it('names a request by its route pattern', () => {
  expect(routePattern({ route: { path: '/api/apps/:id' } })).toBe('/api/apps/:id');
  expect(routePattern({})).toBeUndefined();
});
