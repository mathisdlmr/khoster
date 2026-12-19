import { defineConfig, devices } from '@playwright/test';

// Ports apart from `pnpm dev` (3000/3001): the e2e API runs with a 5 s access token.
const WEB = 'http://localhost:3100';
const API = 'http://localhost:3101';
// Postgres, Redis and Mailpit from docker compose, with the dummy values of .env.example.
const envFile = '--env-file=../../.env.example';

export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.e2e.ts',
  timeout: 60_000,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: WEB, trace: 'retain-on-failure', ...devices['Desktop Chrome'] },
  webServer: [
    {
      // Needs `pnpm --filter api build` first (the root `test:e2e` script does it).
      name: 'api',
      cwd: '../api',
      command: `pnpm exec concurrently -k -n api,worker "node ${envFile} dist/main.js" "node ${envFile} dist/worker.js"`,
      url: `${API}/api/health`,
      env: { API_PORT: '3101', WEB_URL: WEB, JWT_ACCESS_TTL: '5', LOG_LEVEL: 'warn' },
      reuseExistingServer: false,
    },
    {
      name: 'web',
      // The standalone server, as in the image (apps/web/Dockerfile).
      command:
        'pnpm build && cp -r .next/static .next/standalone/apps/web/.next/ && HOSTNAME=localhost PORT=3100 node .next/standalone/apps/web/server.js',
      url: WEB,
      env: { API_URL: API },
      timeout: 180_000,
      reuseExistingServer: false,
    },
  ],
});
