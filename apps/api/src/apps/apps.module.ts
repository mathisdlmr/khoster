import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { GitopsModule } from '../gitops/gitops.module';
import { RELEASES_QUEUE } from '../releases/releases.queue';
import { AppsController } from './apps.controller';
import { AppsService } from './apps.service';

@Module({
  imports: [BullModule.registerQueue({ name: RELEASES_QUEUE }), GitopsModule],
  controllers: [AppsController],
  providers: [AppsService],
  exports: [AppsService],
})
export class AppsModule {}
