import { Global, Inject, Injectable, Logger, Module, type OnModuleDestroy } from '@nestjs/common';
import { Redis } from 'ioredis';
import { CONFIG, type Config } from './config';

export const REDIS = Symbol('REDIS');

@Injectable()
class RedisCloser implements OnModuleDestroy {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}
  async onModuleDestroy() {
    await this.redis.quit();
  }
}

/** Plain Redis client (rate limiting). BullMQ opens its own connections (queue.ts). */
@Global()
@Module({
  providers: [
    {
      provide: REDIS,
      inject: [CONFIG],
      // lazyConnect: no connection until the first command (tests that never touch Redis stay quiet).
      useFactory: (config: Config) => {
        const redis = new Redis(config.REDIS_URL, { lazyConnect: true });
        // Without a listener, ioredis prints connection errors to the console, outside the JSON logs.
        const logger = new Logger('Redis');
        redis.on('error', (err: Error) => logger.error({ err }, 'Redis connection error'));
        return redis;
      },
    },
    RedisCloser,
  ],
  exports: [REDIS],
})
export class RedisModule {}
