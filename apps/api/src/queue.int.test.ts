import { BullModule, InjectQueue, Processor } from '@nestjs/bullmq';
import { Injectable, Logger, type INestApplicationContext } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { RedisContainer, type StartedRedisContainer } from '@testcontainers/redis';
import type { Job, Queue } from 'bullmq';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { registry } from './metrics';
import { LoggedWorkerHost, redisConnection } from './queue';

@Processor('flaky')
class FlakyProcessor extends LoggedWorkerHost {
  async process(): Promise<void> {
    throw new Error('SMTP timeout');
  }
  protected describe(job: Job) {
    return { template: (job.data as { template: string }).template };
  }
}

@Injectable()
class Producer {
  constructor(@InjectQueue('flaky') readonly queue: Queue) {}
}

let redis: StartedRedisContainer;
let app: INestApplicationContext;

beforeAll(async () => {
  redis = await new RedisContainer('redis:8').start();
  const module = await Test.createTestingModule({
    imports: [
      BullModule.forRoot({ connection: redisConnection(redis.getConnectionUrl()) }),
      BullModule.registerQueue({ name: 'flaky' }),
    ],
    providers: [FlakyProcessor, Producer],
  }).compile();
  app = await module.init();
}, 120_000);

afterAll(async () => {
  await app?.close();
  await redis?.stop();
});

it('logs every failed attempt, then an error naming the queue and job once retries run out', async () => {
  const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

  await app.get(Producer).queue.add('send-email', { template: 'invitation' }, { attempts: 2 });

  await vi.waitFor(() => expect(error).toHaveBeenCalled(), { timeout: 10_000 });
  expect(warn).toHaveBeenCalledWith(
    expect.objectContaining({ queue: 'flaky', job: 'send-email', attempt: 1, attempts: 2 }),
    expect.stringContaining('attempt 1/2'),
  );
  expect(error).toHaveBeenCalledWith(
    expect.objectContaining({
      queue: 'flaky',
      job: 'send-email',
      template: 'invitation',
      attempt: 2,
      err: expect.objectContaining({ message: 'SMTP timeout' }),
    }),
    expect.stringContaining('giving up'),
  );
  const failures = await registry.getSingleMetricAsString('khoster_job_failures_total');
  const series = (final: boolean) =>
    `khoster_job_failures_total{queue="flaky",job="send-email",template="invitation",final="${final}"} 1`;
  expect(failures).toContain(series(false));
  expect(failures).toContain(series(true));
});
