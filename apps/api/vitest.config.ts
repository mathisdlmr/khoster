import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // esbuild drops decorator metadata, which Nest dependency injection needs: compile with SWC.
  plugins: [swc.vite()],
  test: {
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
