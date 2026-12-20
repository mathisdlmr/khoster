import { expect, it } from 'vitest';
import { loadConfig } from './config';

it('applies defaults', () => {
  const config = loadConfig({
    DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
    REDIS_URL: 'redis://localhost:6379',
    SMTP_HOST: 'localhost',
    SMTP_PORT: '1025',
    JWT_SECRET: 'x'.repeat(32),
  });
  expect(config).toMatchObject({
    API_PORT: 3001,
    LOG_LEVEL: 'info',
    NODE_ENV: 'development',
    JWT_ACCESS_TTL: 900,
  });
});

it('names every invalid variable', () => {
  expect(() => loadConfig({ API_PORT: 'abc' })).toThrow(/API_PORT[\s\S]*DATABASE_URL/);
});

it('treats the empty GitHub App variables of .env.example as unset', () => {
  const base = {
    DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
    REDIS_URL: 'redis://localhost:6379',
    SMTP_HOST: 'localhost',
    SMTP_PORT: '1025',
    JWT_SECRET: 'x'.repeat(32),
  };
  expect(
    loadConfig({ ...base, GITHUB_APP_ID: '', GITHUB_INSTALLATION_ID: '' }).GITHUB_INSTALLATION_ID,
  ).toBeUndefined();
  expect(loadConfig({ ...base, GITHUB_INSTALLATION_ID: '42' }).GITHUB_INSTALLATION_ID).toBe(42);
  expect(() => loadConfig({ ...base, GITHUB_INSTALLATION_ID: 'abc' })).toThrow(
    /GITHUB_INSTALLATION_ID/,
  );
});
