import { createServer, type Server, type Socket } from 'node:net';
import type { AddressInfo } from 'node:net';
import type { Transporter } from 'nodemailer';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Config } from '../config';
import { mailTransportProvider } from './mail-transport';

// An SMTP server that accepts the connection and never says a word (the production incident:
// a send to Resend that hung). The transport must give up on its own so the job fails and retries.
const sockets: Socket[] = [];
let server: Server;

beforeAll(async () => {
  server = createServer((socket) => sockets.push(socket));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
});

afterAll(() => {
  sockets.forEach((socket) => socket.destroy());
  server.close();
});

it('fails a send to a silent SMTP server within seconds', async () => {
  const { port } = server.address() as AddressInfo;
  const transport = mailTransportProvider.useFactory({
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: port,
  } as Config) as Transporter;

  const started = Date.now();
  await expect(
    transport.sendMail({ from: 'a@test', to: 'b@test', subject: 's', text: 't' }),
  ).rejects.toMatchObject({ code: 'ETIMEDOUT' });
  expect(Date.now() - started).toBeLessThan(15_000);
}, 20_000);
