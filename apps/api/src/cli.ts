import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { parseArgs } from 'node:util';
import { AuditModule } from './audit/audit.service';
import { assertConfig, ConfigModule } from './config';
import { PrismaModule } from './prisma/prisma.service';
import { UsersModule, UsersService } from './users/users.service';

const usage = 'Usage: cli create-admin --email <email> [--name <display name>] [--slug <slug>]';

@Module({ imports: [ConfigModule, PrismaModule, AuditModule, UsersModule] })
class CliModule {}

/** "Jean.Dupont-2@x.fr" → "jeandupont2". The slug schema rejects what is still invalid. */
const slugFromEmail = (email: string) =>
  email
    .split('@')[0]!
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 20);

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { email: { type: 'string' }, name: { type: 'string' }, slug: { type: 'string' } },
  });
  if (positionals[0] !== 'create-admin' || !values.email) {
    console.error(usage);
    process.exit(2);
  }
  assertConfig();

  const app = await NestFactory.createApplicationContext(CliModule, { logger: ['error', 'warn'] });
  try {
    const slug = values.slug ?? slugFromEmail(values.email);
    const { user, password } = await app.get(UsersService).createAdmin({
      email: values.email,
      displayName: values.name ?? slug,
      slug,
    });
    console.log(`Admin ${user.email} created (slug: ${user.slug}).`);
    console.log(`Temporary password, shown only once: ${password}`);
    console.log('Replace it with "Forgot password" on the login page.');
  } finally {
    await app.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
