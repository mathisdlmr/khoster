// First: instrumentations patch the modules required after them.
import { startTracing } from './tracing';
startTracing('khoster-worker');

import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import { assertConfig, CONFIG, type Config } from './config';
import { startMetricsServer } from './metrics';
import { WorkerModule } from './worker.module';

async function bootstrap() {
  assertConfig();
  const app = await NestFactory.createApplicationContext(WorkerModule, { bufferLogs: true });
  const logger = app.get(Logger);
  app.useLogger(logger);
  app.enableShutdownHooks();
  const { METRICS_PORT } = app.get<Config>(CONFIG);
  if (METRICS_PORT) startMetricsServer(METRICS_PORT); // the worker's only port
  logger.log('Worker started', 'Worker');
}
void bootstrap();
