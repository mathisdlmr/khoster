import { BullModule, OnWorkerEvent, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import { BullMQOtel } from 'bullmq-otel';
import { CONFIG, type Config } from './config';
import { jobDuration, jobFailures, jobsCompleted } from './metrics';

/** Metric labels of a job: the email template too, an email failing is worth knowing which. */
export function jobMetricLabels(job: Job) {
  const template = (job.data as { template?: unknown } | undefined)?.template;
  return {
    queue: job.queueName,
    job: job.name,
    template: typeof template === 'string' ? template : '',
  };
}

function observeDuration(job: Job) {
  if (job.processedOn && job.finishedOn) {
    jobDuration.observe(jobMetricLabels(job), (job.finishedOn - job.processedOn) / 1000);
  }
}

/** ioredis options from a redis:// or rediss:// URL (ioredis itself only takes options). */
export function redisConnection(url: string) {
  const u = new URL(url);
  return {
    host: u.hostname,
    port: Number(u.port || 6379),
    username: decodeURIComponent(u.username) || undefined,
    password: decodeURIComponent(u.password) || undefined,
    db: Number(u.pathname.slice(1) || 0),
    tls: u.protocol === 'rediss:' ? {} : undefined,
  };
}

export const queueModule = BullModule.forRootAsync({
  inject: [CONFIG],
  useFactory: (config: Config) => ({
    connection: redisConnection(config.REDIS_URL),
    // Carries the trace context in each job: a trace runs from the API request to the worker.
    telemetry: new BullMQOtel({ tracerName: 'khoster' }),
  }),
});

/**
 * Base of every BullMQ processor. BullMQ reports a failed job only through worker events: without
 * these handlers, a job that throws (an SMTP timeout...) retries and dies without a single log line.
 * Each attempt logs a warning, the last one an error naming the queue and the job.
 */
export abstract class LoggedWorkerHost extends WorkerHost {
  protected readonly logger = new Logger(this.constructor.name);

  /** Extra fields for the failure logs (never personal data such as a recipient). */
  protected describe?(job: Job): Record<string, unknown>;

  @OnWorkerEvent('failed')
  onFailed(job: Job | undefined, err: Error) {
    if (!job) return this.logger.error({ err }, 'Job failed (job data lost)');
    const attempts = job.opts.attempts ?? 1;
    const fields = {
      queue: job.queueName,
      job: job.name,
      jobId: job.id,
      attempt: job.attemptsMade,
      attempts,
      ...this.describe?.(job),
      err,
    };
    const label = `${job.queueName}/${job.name} (job ${job.id})`;
    const final = job.attemptsMade >= attempts;
    jobFailures.inc({ ...jobMetricLabels(job), final: String(final) });
    observeDuration(job);
    if (final) {
      this.logger.error(fields, `Job ${label} failed after ${attempts} attempts, giving up`);
    } else {
      this.logger.warn(fields, `Job ${label} failed, attempt ${job.attemptsMade}/${attempts}`);
    }
  }

  @OnWorkerEvent('completed')
  onCompleted(job: Job) {
    jobsCompleted.inc(jobMetricLabels(job));
    observeDuration(job);
  }

  /** The worker lost a job's lock (crash, blocked event loop): BullMQ hands it to another run. */
  @OnWorkerEvent('stalled')
  onStalled(jobId: string) {
    this.logger.warn({ jobId }, `Job ${jobId} stalled, it will be retried`);
  }

  /** Worker-level errors, Redis connection included. */
  @OnWorkerEvent('error')
  onError(err: Error) {
    this.logger.error({ err }, 'Worker error');
  }
}
