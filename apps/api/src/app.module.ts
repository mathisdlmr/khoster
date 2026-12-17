import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { HttpExceptionFilter } from './common/http-exception.filter';
import { ConfigModule } from './config';
import { HealthController } from './health/health.controller';
import { loggingModule } from './logging';

@Module({
  imports: [ConfigModule, loggingModule],
  controllers: [HealthController],
  providers: [{ provide: APP_FILTER, useClass: HttpExceptionFilter }],
})
export class AppModule {}
