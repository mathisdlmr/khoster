import type { EmailName, EmailTemplates } from '@khoster/emails';
import type { JobsOptions } from 'bullmq';

export const NOTIFICATIONS_QUEUE = 'notifications';

export interface SendEmailJob<N extends EmailName = EmailName> {
  to: string;
  template: N;
  props: EmailTemplates[N];
}

// Job data can hold single-use links (invitation, reset): keep it in Redis no longer than needed.
export const sendEmailJobOptions: JobsOptions = {
  attempts: 5,
  backoff: { type: 'exponential', delay: 10_000 },
  removeOnComplete: true,
  removeOnFail: { age: 7 * 24 * 3600 },
};
