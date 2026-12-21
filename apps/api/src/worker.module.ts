import { Module } from '@nestjs/common';
import { ArgoCdModule } from './argocd/argocd.service';
import { ClusterModule } from './cluster/cluster.service';
import { ConfigModule } from './config';
import { GitHubModule } from './github/github.service';
import { GitopsWorkerModule } from './gitops/gitops.module';
import { loggingModule } from './logging';
import { MetricsCollectorModule } from './metrics.collector';
import { NotificationsWorkerModule } from './notifications/notifications.module';
import { PrismaModule } from './prisma/prisma.service';
import { queueModule } from './queue';
import { ReleasesWorkerModule } from './releases/releases.module';
import { StorageModule } from './storage/storage.service';
import { RedisModule } from './redis';

@Module({
  imports: [
    ConfigModule,
    loggingModule,
    PrismaModule,
    RedisModule,
    queueModule,
    GitHubModule,
    ClusterModule,
    ArgoCdModule,
    NotificationsWorkerModule,
    GitopsWorkerModule,
    StorageModule,
    ReleasesWorkerModule,
    MetricsCollectorModule,
  ],
})
export class WorkerModule {}
