import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { assertConfig } from './config';
import { WorkerModule } from './worker.module';

async function bootstrap() {
  assertConfig();
  const app = await NestFactory.createApplicationContext(WorkerModule);
  app.enableShutdownHooks();
  new Logger('Worker').log('Worker started');
}
void bootstrap();
