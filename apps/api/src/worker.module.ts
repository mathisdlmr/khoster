import { Module } from '@nestjs/common';
import { ConfigModule } from './config';
import { GitHubModule } from './github/github.service';
import { GitopsWorkerModule } from './gitops/gitops.module';
import { loggingModule } from './logging';
import { NotificationsWorkerModule } from './notifications/notifications.module';
import { PrismaModule } from './prisma/prisma.service';
import { queueModule } from './queue';

@Module({
  imports: [
    ConfigModule,
    loggingModule,
    PrismaModule,
    queueModule,
    GitHubModule,
    NotificationsWorkerModule,
    GitopsWorkerModule,
  ],
})
export class WorkerModule {}
