import { BullModule } from '@nestjs/bullmq';
import { CONFIG, type Config } from './config';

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
  useFactory: (config: Config) => ({ connection: redisConnection(config.REDIS_URL) }),
});
