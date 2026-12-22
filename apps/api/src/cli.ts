import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { parseArgs } from 'node:util';
import { AuditModule } from './audit/audit.service';
import { assertConfig, ConfigModule } from './config';
import { GitopsModule } from './gitops/gitops.module';
import { GitopsService } from './gitops/gitops.service';
import { PrismaModule, PrismaService } from './prisma/prisma.service';
import { queueModule } from './queue';
import { UsersModule } from './users/users.module';
import { slugFromEmail, UsersService } from './users/users.service';
import { ClusterModule } from './cluster/cluster.service';

const usage = `Usage:
  cli create-admin --email <email> [--name <display name>] [--slug <slug>]
  cli backfill-tenants      queue the tenant of every account (idempotent)`;

@Module({
  // ClusterModule: global in the app, needed by AppsService through UsersModule.
  imports: [
    ConfigModule,
    PrismaModule,
    AuditModule,
    ClusterModule,
    UsersModule,
    queueModule,
    GitopsModule,
  ],
})
class CliModule {}

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { email: { type: 'string' }, name: { type: 'string' }, slug: { type: 'string' } },
  });
  const command = positionals[0];
  if (!(command === 'create-admin' && values.email) && command !== 'backfill-tenants') {
    console.error(usage);
    process.exit(2);
  }
  assertConfig();

  const app = await NestFactory.createApplicationContext(CliModule, { logger: ['error', 'warn'] });
  try {
    if (command === 'backfill-tenants') {
      // Accounts created before tenants were provisioned at registration (M4), the admin included.
      const users = await app
        .get(PrismaService)
        .user.findMany({ select: { id: true, slug: true } });
      for (const user of users) await app.get(GitopsService).createTenant(user.id);
      console.log(
        `Queued the tenant of ${users.length} account(s): ${users.map((u) => u.slug).join(', ')}`,
      );
      return;
    }

    const email = values.email!;
    const slug = values.slug ?? slugFromEmail(email);
    const { user, password } = await app.get(UsersService).createAdmin({
      email,
      displayName: values.name ?? slug,
      slug,
    });
    await app.get(GitopsService).createTenant(user.id);
    console.log(`Admin ${user.email} created (slug: ${user.slug}), tenant queued.`);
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
