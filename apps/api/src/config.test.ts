import { expect, it } from 'vitest';
import { loadConfig } from './config';

it('applies defaults', () => {
  const config = loadConfig({
    DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
    REDIS_URL: 'redis://localhost:6379',
    SMTP_HOST: 'localhost',
    SMTP_PORT: '1025',
  });
  expect(config).toMatchObject({ API_PORT: 3001, LOG_LEVEL: 'info', NODE_ENV: 'development' });
});

it('names every invalid variable', () => {
  expect(() => loadConfig({ API_PORT: 'abc' })).toThrow(/API_PORT[\s\S]*DATABASE_URL/);
});
