import { errorResponseSchema, healthResponseSchema } from '@khoster/contracts';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { AppModule } from '../app.module';
import { configureApp } from '../app.setup';

let app: NestExpressApplication;

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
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
