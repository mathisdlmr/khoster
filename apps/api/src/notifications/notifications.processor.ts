import { renderEmail } from '@khoster/emails';
import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Inject, Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import type { Transporter } from 'nodemailer';
import { CONFIG, type Config } from '../config';
import { MAIL_TRANSPORT } from './mail-transport';
import { NOTIFICATIONS_QUEUE, type SendEmailJob } from './notifications.queue';

@Processor(NOTIFICATIONS_QUEUE)
export class NotificationsProcessor extends WorkerHost {
  private readonly logger = new Logger(NotificationsProcessor.name);

  constructor(
    @Inject(MAIL_TRANSPORT) private readonly transport: Transporter,
    @Inject(CONFIG) private readonly config: Config,
  ) {
    super();
  }

  async process(job: Job): Promise<void> {
    if (job.name !== 'send-email') throw new Error(`Unknown job ${job.name}`);
    const { to, template, props } = job.data as SendEmailJob;
    const email = await renderEmail(template, props);
    await this.transport.sendMail({ from: this.config.SMTP_FROM, to, ...email });
    // No recipient in logs: it is personal data, the job id is enough to correlate.
    this.logger.log(`Sent ${template} email (job ${job.id})`);
  }
}
