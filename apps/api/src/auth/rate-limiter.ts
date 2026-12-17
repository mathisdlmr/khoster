import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { REDIS } from '../redis';

@Injectable()
export class RateLimiter {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  /**
   * Counts one hit on every key; throws 429 once any key goes over `limit` in its window.
   * ponytail: fixed window (up to 2× limit across a window boundary); sliding window if that matters.
   */
  async consume(keys: string[], limit: number, windowSeconds: number): Promise<void> {
    const multi = this.redis.multi();
    for (const key of keys)
      multi.incr(`ratelimit:${key}`).expire(`ratelimit:${key}`, windowSeconds, 'NX');
    const results = (await multi.exec()) ?? [];
    const counts = keys.map((_, i) => Number(results[i * 2]?.[1]));
    if (counts.some((count) => count > limit)) {
      throw new HttpException(
        { code: 'TOO_MANY_REQUESTS', message: 'Too many attempts, try again later' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }
}
