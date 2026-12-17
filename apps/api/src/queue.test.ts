import { expect, it } from 'vitest';
import { redisConnection } from './queue';

it('parses a plain local URL', () => {
  expect(redisConnection('redis://localhost:6379')).toEqual({
    host: 'localhost',
    port: 6379,
    username: undefined,
    password: undefined,
    db: 0,
    tls: undefined,
  });
});

it('parses credentials, database and TLS', () => {
  expect(redisConnection('rediss://default:p%40ss@redis.khoster.svc:6380/2')).toEqual({
    host: 'redis.khoster.svc',
    port: 6380,
    username: 'default',
    password: 'p@ss',
    db: 2,
    tls: {},
  });
});
