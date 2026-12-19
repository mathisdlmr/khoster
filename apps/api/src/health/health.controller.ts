import type { HealthResponse } from '@khoster/contracts';
import { Controller, Get, Inject, Logger, ServiceUnavailableException } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { Public } from '../auth/decorators';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS } from '../redis';

const CHECK_TIMEOUT_MS = 2000;

/** Rejects after ms: a dependency that hangs (ioredis queues commands while reconnecting) is not ready. */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('timeout')), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

@Controller('health')
export class HealthController {
  private readonly logger = new Logger(HealthController.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  /** Liveness: the process answers. No dependency here, or a database outage would restart every pod. */
  @Public()
  @Get()
  check(): HealthResponse {
    return { status: 'ok' };
  }

  /** Readiness: Postgres and Redis answer, otherwise the pod leaves the Service endpoints. */
  @Public()
  @Get('ready')
  async ready(): Promise<HealthResponse> {
    const checks = await Promise.allSettled([
      withTimeout(this.prisma.$queryRaw`SELECT 1`, CHECK_TIMEOUT_MS),
      withTimeout(this.redis.ping(), CHECK_TIMEOUT_MS),
    ]);
    const failed = ['postgres', 'redis'].filter((_, i) => checks[i]!.status === 'rejected');
    if (failed.length > 0) {
      // The route is public (Ingress): what is down goes to the logs, not to the response.
      this.logger.warn(`Not ready: ${failed.join(', ')} unavailable`);
      throw new ServiceUnavailableException();
    }
    return { status: 'ok' };
  }
}
