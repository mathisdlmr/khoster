import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { GitopsModule } from '../gitops/gitops.module';
import { InfisicalModule } from '../infisical/infisical.service';
import { ActivityModule } from '../activity/activity.service';
import { LogsModule } from '../logs/logs.service';
import { RELEASES_QUEUE } from '../releases/releases.queue';
import { AppsController } from './apps.controller';
import { AppsService } from './apps.service';

@Module({
  imports: [
    BullModule.registerQueue({ name: RELEASES_QUEUE }),
    GitopsModule,
    InfisicalModule,
    LogsModule,
    ActivityModule,
  ],
  controllers: [AppsController],
  providers: [AppsService],
  exports: [AppsService],
})
export class AppsModule {}
