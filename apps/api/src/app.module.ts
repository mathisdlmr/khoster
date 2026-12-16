import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { AuditModule } from './audit/audit.service';
import { AuthModule } from './auth/auth.module';
import { HttpExceptionFilter } from './common/http-exception.filter';
import { ConfigModule } from './config';
import { HealthController } from './health/health.controller';
import { loggingModule } from './logging';
import { PrismaModule } from './prisma/prisma.service';
import { RedisModule } from './redis';

@Module({
  imports: [ConfigModule, loggingModule, PrismaModule, RedisModule, AuditModule, AuthModule],
  controllers: [HealthController],
  providers: [{ provide: APP_FILTER, useClass: HttpExceptionFilter }],
})
export class AppModule {}
