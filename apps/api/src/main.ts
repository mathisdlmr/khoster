// First: instrumentations patch the modules required after them.
import { startTracing } from './tracing';
startTracing('khoster-api');

import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { assertConfig, CONFIG, type Config } from './config';
import { startMetricsServer } from './metrics';

async function bootstrap() {
  assertConfig();
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
    rawBody: true, // GitHub webhook signature, over the exact bytes received
  });
  app.useLogger(app.get(Logger));
  configureApp(app);
  app.enableShutdownHooks();
  const config = app.get<Config>(CONFIG);
  if (config.METRICS_PORT) startMetricsServer(config.METRICS_PORT);
  await app.listen(config.API_PORT);
}
void bootstrap();
