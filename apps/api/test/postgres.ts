import { execFileSync } from 'node:child_process';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';

/**
 * Throwaway Postgres 18 with every migration applied. Start once per test file (beforeAll):
 * starting a container takes a few seconds.
 */
export async function startPostgres(): Promise<{ url: string; stop: () => Promise<void> }> {
  const container: StartedPostgreSqlContainer = await new PostgreSqlContainer(
    'postgres:18',
  ).start();
  const url = container.getConnectionUri();
  execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
    cwd: `${__dirname}/..`,
    env: { ...process.env, DATABASE_URL: url },
    stdio: 'pipe',
  });
  return { url, stop: async () => void (await container.stop()) };
}
