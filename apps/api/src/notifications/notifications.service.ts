import type { EmailName, EmailTemplates } from '@khoster/emails';
import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { NOTIFICATIONS_QUEUE, sendEmailJobOptions, type SendEmailJob } from './notifications.queue';

/** Producer side, used by the api: emails are always sent by the worker. */
@Injectable()
export class NotificationsService {
  constructor(@InjectQueue(NOTIFICATIONS_QUEUE) private readonly queue: Queue) {}

  async sendEmail<N extends EmailName>(to: string, template: N, props: EmailTemplates[N]) {
    const data: SendEmailJob<N> = { to, template, props };
    await this.queue.add('send-email', data, sendEmailJobOptions);
  }
}
