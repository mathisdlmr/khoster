import { errorResponseSchema, healthResponseSchema } from '@khoster/contracts';
import { APP_FILTER } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { configureApp } from '../app.setup';
import { HttpExceptionFilter } from '../common/http-exception.filter';
import { HealthController } from './health.controller';

// Unit-level: no database or Redis. The full app is covered by the *.int.test.ts files.
let app: NestExpressApplication;

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({
    controllers: [HealthController],
    providers: [{ provide: APP_FILTER, useClass: HttpExceptionFilter }],
  }).compile();
  app = moduleRef.createNestApplication<NestExpressApplication>();
  configureApp(app);
  await app.init();
});

afterAll(() => app.close());

it('GET /api/health matches the contract', async () => {
  const res = await request(app.getHttpServer()).get('/api/health').expect(200);
  expect(healthResponseSchema.parse(res.body)).toEqual({ status: 'ok' });
});

it('formats errors with the global filter', async () => {
  const res = await request(app.getHttpServer()).get('/api/nope').expect(404);
  expect(errorResponseSchema.parse(res.body).error.code).toBe('NOT_FOUND');
});
