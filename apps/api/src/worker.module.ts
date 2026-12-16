import { Module } from '@nestjs/common';
import { ConfigModule } from './config';
import { loggingModule } from './logging';
import { NotificationsWorkerModule } from './notifications/notifications.module';
import { PrismaModule } from './prisma/prisma.service';
import { queueModule } from './queue';

@Module({
  imports: [ConfigModule, loggingModule, PrismaModule, queueModule, NotificationsWorkerModule],
})
export class WorkerModule {}
