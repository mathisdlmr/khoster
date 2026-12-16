import type { Job } from 'bullmq';
import { createTransport } from 'nodemailer';
import { expect, it, vi } from 'vitest';
import type { Config } from '../config';
import { NotificationsProcessor } from './notifications.processor';
import type { SendEmailJob } from './notifications.queue';

const transport = createTransport({ jsonTransport: true }); // nodemailer's built-in fake
const processor = new NotificationsProcessor(transport, {
  SMTP_FROM: 'Khoster <noreply@test>',
} as Config);

const data: SendEmailJob<'invitation'> = {
  to: 'alice@example.com',
  template: 'invitation',
  props: {
    inviterName: 'Mathis',
    inviteUrl: 'https://x/invite/t0k',
    expiresAt: '2026-12-23T10:00:00Z',
  },
};

it('renders the template and sends it', async () => {
  const send = vi.spyOn(transport, 'sendMail');
  await processor.process({ id: '1', name: 'send-email', data } as Job);

  expect(send).toHaveBeenCalledWith(
    expect.objectContaining({
      from: 'Khoster <noreply@test>',
      to: 'alice@example.com',
      subject: "Mathis t'invite sur Khoster",
      html: expect.stringContaining('https://x/invite/t0k'),
      text: expect.stringContaining('https://x/invite/t0k'),
    }),
  );
});

it('rejects unknown jobs so they fail visibly', async () => {
  await expect(processor.process({ id: '2', name: 'nope', data } as Job)).rejects.toThrow(
    'Unknown job',
  );
});
