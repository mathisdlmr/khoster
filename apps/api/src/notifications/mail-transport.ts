import { createTransport, type Transporter } from 'nodemailer';
import { CONFIG, type Config } from '../config';

export const MAIL_TRANSPORT = Symbol('MAIL_TRANSPORT');

/** SMTP: Mailpit in dev, Resend in production (port 465 = implicit TLS). */
export const mailTransportProvider = {
  provide: MAIL_TRANSPORT,
  inject: [CONFIG],
  useFactory: (config: Config): Transporter =>
    createTransport({
      host: config.SMTP_HOST,
      port: config.SMTP_PORT,
      secure: config.SMTP_PORT === 465,
      auth: config.SMTP_USER ? { user: config.SMTP_USER, pass: config.SMTP_PASSWORD } : undefined,
      // nodemailer waits up to 2 min to connect and 10 min on a silent socket: a stuck SMTP server
      // would hold the job that long. Fail fast instead, the job is retried with backoff.
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 30_000,
    }),
};
