import { afterAll, beforeAll, expect, it } from 'vitest';
import { startPostgres } from '../../test/postgres';
import type { Config } from '../config';
import { PrismaService } from './prisma.service';

let prisma: PrismaService;
let stop: () => Promise<void>;

beforeAll(async () => {
  const pg = await startPostgres();
  stop = pg.stop;
  prisma = new PrismaService({ DATABASE_URL: pg.url } as Config);
}, 120_000);

afterAll(async () => {
  await prisma?.$disconnect();
  await stop?.();
});

const alice = {
  email: 'alice@example.com',
  passwordHash: 'x',
  displayName: 'Alice',
  slug: 'alice',
};

it('writes then reads a user with database defaults', async () => {
  const created = await prisma.user.create({ data: alice });
  const read = await prisma.user.findUniqueOrThrow({ where: { slug: 'alice' } });

  expect(read).toMatchObject({ id: created.id, role: 'USER', status: 'ACTIVE' });
  expect(read.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7/); // uuidv7
});

it('treats emails case-insensitively (citext)', async () => {
  await expect(
    prisma.user.create({ data: { ...alice, email: 'ALICE@example.com', slug: 'alice2' } }),
  ).rejects.toThrow(/Unique constraint/);
  expect(await prisma.user.findUnique({ where: { email: 'Alice@Example.com' } })).not.toBeNull();
});
