import { BullModule, InjectQueue } from '@nestjs/bullmq';
import { Injectable, Module, type OnApplicationBootstrap } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { AppsModule } from '../apps/apps.module';
import { GitopsModule } from '../gitops/gitops.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { ReleasesController } from './releases.controller';
import { RECONCILE_EVERY_MS, ReleaseReconciler } from './reconcile';
import { ReleasesProcessor } from './releases.processor';
import { RELEASES_QUEUE } from './releases.queue';
import { ReleasesService } from './releases.service';
import { RateLimiter } from '../auth/rate-limiter';

const queue = BullModule.registerQueue({ name: RELEASES_QUEUE });

@Module({
  imports: [queue, AppsModule, GitopsModule, NotificationsModule],
  controllers: [ReleasesController],
  providers: [ReleasesService, RateLimiter],
})
export class ReleasesModule {}

/** Plans reconcile-releases once: upserting the scheduler on every start keeps a single one. */
@Injectable()
class ReconcileScheduler implements OnApplicationBootstrap {
  constructor(@InjectQueue(RELEASES_QUEUE) private readonly queue: Queue) {}

  async onApplicationBootstrap() {
    await this.queue.upsertJobScheduler(
      'reconcile-releases',
      { every: RECONCILE_EVERY_MS },
      { name: 'reconcile-releases', opts: { removeOnComplete: true, removeOnFail: 100 } },
    );
  }
}

@Module({
  imports: [queue, GitopsModule, NotificationsModule],
  providers: [ReleasesProcessor, ReleaseReconciler, ReconcileScheduler],
})
export class ReleasesWorkerModule {}
