import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { RELEASES_QUEUE } from '../releases/releases.queue';
import { WebhooksController } from './webhooks.controller';
import { WebhooksService } from './webhooks.service';

@Module({
  imports: [BullModule.registerQueue({ name: RELEASES_QUEUE })],
  controllers: [WebhooksController],
  providers: [WebhooksService],
})
export class WebhooksModule {}
