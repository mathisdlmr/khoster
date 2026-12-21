import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { mailTransportProvider } from './mail-transport';
import { NotificationsProcessor } from './notifications.processor';
import { NOTIFICATIONS_QUEUE } from './notifications.queue';
import { NotificationsService } from './notifications.service';
import { ReleaseNotifier } from './release-notifier';

const queue = BullModule.registerQueue({ name: NOTIFICATIONS_QUEUE });

/** api: enqueue notifications. */
@Module({
  imports: [queue],
  providers: [NotificationsService, ReleaseNotifier],
  exports: [NotificationsService, ReleaseNotifier],
})
export class NotificationsModule {}

/** worker: consume them. */
@Module({ imports: [queue], providers: [NotificationsProcessor, mailTransportProvider] })
export class NotificationsWorkerModule {}
