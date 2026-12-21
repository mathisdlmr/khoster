import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { AppsModule } from '../apps/apps.module';
import { GitopsModule } from '../gitops/gitops.module';
import { ReleasesController } from './releases.controller';
import { ReleasesProcessor } from './releases.processor';
import { RELEASES_QUEUE } from './releases.queue';
import { ReleasesService } from './releases.service';

const queue = BullModule.registerQueue({ name: RELEASES_QUEUE });

@Module({
  imports: [queue, AppsModule, GitopsModule],
  controllers: [ReleasesController],
  providers: [ReleasesService],
})
export class ReleasesModule {}

@Module({ imports: [queue], providers: [ReleasesProcessor] })
export class ReleasesWorkerModule {}
