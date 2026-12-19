import { errorResponseSchema, healthResponseSchema } from '@khoster/contracts';
import { Controller, Get, Req } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { Request } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { configureApp } from '../app.setup';
import { HttpExceptionFilter } from '../common/http-exception.filter';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS } from '../redis';
import { HealthController } from './health.controller';

// Unit-level: fake Postgres and Redis. The full app is covered by the *.int.test.ts files.
const deps = {
  postgres: (): Promise<unknown> => Promise.resolve(1),
  redis: (): Promise<unknown> => Promise.resolve('PONG'),
};

@Controller('test-ip')
class IpController {
  @Get()
  ip(@Req() req: Request) {
    return { ip: req.ip };
  }
}

let app: NestExpressApplication;

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({
    controllers: [HealthController, IpController],
    providers: [
      { provide: APP_FILTER, useClass: HttpExceptionFilter },
      { provide: PrismaService, useValue: { $queryRaw: () => deps.postgres() } },
      { provide: REDIS, useValue: { ping: () => deps.redis() } },
    ],
  }).compile();
  app = moduleRef.createNestApplication<NestExpressApplication>();
  configureApp(app);
  await app.init();
});

beforeEach(() => {
  deps.postgres = () => Promise.resolve(1);
  deps.redis = () => Promise.resolve('PONG');
});

afterAll(() => app.close());

it('GET /api/health matches the contract', async () => {
  const res = await request(app.getHttpServer()).get('/api/health').expect(200);
  expect(healthResponseSchema.parse(res.body)).toEqual({ status: 'ok' });
});

it('liveness does not depend on Postgres or Redis', async () => {
  deps.postgres = () => Promise.reject(new Error('down'));
  await request(app.getHttpServer()).get('/api/health').expect(200);
});

it('readiness is ok when Postgres and Redis answer', async () => {
  const res = await request(app.getHttpServer()).get('/api/health/ready').expect(200);
  expect(healthResponseSchema.parse(res.body)).toEqual({ status: 'ok' });
});

it.each([
  ['Postgres is down', 'postgres'],
  ['Redis is down', 'redis'],
])('readiness fails with 503 when %s', async (_, dep) => {
  deps[dep as keyof typeof deps] = () => Promise.reject(new Error('ECONNREFUSED'));
  await request(app.getHttpServer()).get('/api/health/ready').expect(503);
});

it('readiness fails when a dependency hangs', async () => {
  deps.postgres = () => new Promise(() => {});
  await request(app.getHttpServer()).get('/api/health/ready').expect(503);
});

it('formats errors with the global filter', async () => {
  const res = await request(app.getHttpServer()).get('/api/nope').expect(404);
  expect(errorResponseSchema.parse(res.body).error.code).toBe('NOT_FOUND');
});

// Production chain: visitor → Cloudflare (appends the visitor IP) → cloudflared pod → Traefik pod
// (trusts forwarded headers from pod IPs, appends cloudflared's) → API. Private hops are trusted.
it.each([
  ['nothing forwarded: the socket peer', undefined, '127.0.0.1'],
  ['the visitor behind cloudflared and Traefik', '203.0.113.7, 10.42.1.5', '203.0.113.7'],
  ['a forged X-Forwarded-For stays to the left', '6.6.6.6, 203.0.113.7, 10.42.1.5', '203.0.113.7'],
  ['a public hop is never skipped', '203.0.113.7, 198.51.100.9', '198.51.100.9'],
])('req.ip: %s', async (_, xff, expected) => {
  const req = request(app.getHttpServer()).get('/api/test-ip');
  if (xff) void req.set('X-Forwarded-For', xff);
  expect((await req.expect(200)).body.ip).toBe(expected);
});
