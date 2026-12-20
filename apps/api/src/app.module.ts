import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { AppsModule } from './apps/apps.module';
import { AuditModule } from './audit/audit.service';
import { AuthModule } from './auth/auth.module';
import { ClusterModule } from './cluster/cluster.service';
import { HttpExceptionFilter } from './common/http-exception.filter';
import { ConfigModule } from './config';
import { HealthController } from './health/health.controller';
import { InvitationsModule } from './invitations/invitations.module';
import { loggingModule } from './logging';
import { PrismaModule } from './prisma/prisma.service';
import { queueModule } from './queue';
import { RedisModule } from './redis';
import { ReleasesModule } from './releases/releases.module';
import { StorageModule } from './storage/storage.service';
import { UsersModule } from './users/users.module';
import { WebhooksModule } from './webhooks/webhooks.module';

@Module({
  imports: [
    ConfigModule,
    loggingModule,
    PrismaModule,
    RedisModule,
    queueModule,
    AuditModule,
    AuthModule,
    UsersModule,
    InvitationsModule,
    ClusterModule,
    AppsModule,
    StorageModule,
    ReleasesModule,
    WebhooksModule,
  ],
  controllers: [HealthController],
  providers: [{ provide: APP_FILTER, useClass: HttpExceptionFilter }],
})
export class AppModule {}
