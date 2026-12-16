import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { HttpExceptionFilter } from './common/http-exception.filter';
import { ConfigModule } from './config';
import { HealthController } from './health/health.controller';
import { loggingModule } from './logging';
import { PrismaModule } from './prisma/prisma.service';

@Module({
  imports: [ConfigModule, loggingModule, PrismaModule],
  controllers: [HealthController],
  providers: [{ provide: APP_FILTER, useClass: HttpExceptionFilter }],
})
export class AppModule {}
