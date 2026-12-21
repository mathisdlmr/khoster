import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // esbuild drops decorator metadata, which Nest dependency injection needs: compile with SWC.
  plugins: [swc.vite()],
  test: {
    // Integration files run in parallel, each with its Postgres and Redis containers, and an
    // authorization matrix logs several users in (argon2): 1.5 s alone, over 5 s under full load.
    testTimeout: 20_000,
    env: {
      NODE_ENV: 'test',
      LOG_LEVEL: 'warn',
      DATABASE_URL: 'postgresql://test:test@localhost:5432/test',
      REDIS_URL: 'redis://localhost:6379',
      SMTP_HOST: 'localhost',
      SMTP_PORT: '1025',
      JWT_SECRET: 'test-secret-test-secret-test-secret',
      CLUSTER_CHECKS: 'false',
      GITHUB_WEBHOOK_SECRET: 'test-webhook-secret',
      GITHUB_OWNER: 'Acme',
      GITHUB_BUILDS_REPO: 'khoster-builds',
    },
  },
});
