import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { assertConfig, CONFIG, type Config } from './config';

async function bootstrap() {
  assertConfig();
  const app = await NestFactory.create(AppModule);
  app.setGlobalPrefix('api');
  app.enableShutdownHooks();
  await app.listen(app.get<Config>(CONFIG).API_PORT);
}
void bootstrap();
