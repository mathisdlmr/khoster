import type { Queue } from 'bullmq';
import { describe, expect, it, vi } from 'vitest';
import { GitopsService } from './gitops.service';

function fakeQueue(existing?: { failed: boolean }) {
  const job = existing && { isFailed: async () => existing.failed, retry: vi.fn() };
  const queue = { on: vi.fn(), getJob: vi.fn(async () => job), add: vi.fn() };
  return { queue, job, service: new GitopsService(queue as unknown as Queue) };
}

describe('GitopsService.createTenant', () => {
  it('queues the job under a fixed id per user', async () => {
    const { queue, service } = fakeQueue();
    await service.createTenant('u1');
    expect(queue.add).toHaveBeenCalledWith(
      'create-tenant',
      { userId: 'u1' },
      expect.objectContaining({ jobId: 'create-tenant-u1' }),
    );
  });

  it('retries a job that ran out of attempts instead of a silent no-op', async () => {
    const { queue, job, service } = fakeQueue({ failed: true });
    await service.createTenant('u1');
    expect(job!.retry).toHaveBeenCalled();
    expect(queue.add).not.toHaveBeenCalled();
  });

  it('leaves a pending job alone', async () => {
    const { queue, job, service } = fakeQueue({ failed: false });
    await service.createTenant('u1');
    expect(job!.retry).not.toHaveBeenCalled();
    expect(queue.add).toHaveBeenCalled();
  });
});
