import { expect, it } from 'vitest';
import { safeNext } from './redirect';

const origin = 'http://localhost:3000';

it.each([
  ['/admin/users', '/admin/users'],
  ['/apps?tab=logs#top', '/apps?tab=logs#top'],
  [null, '/'],
  ['', '/'],
  ['https://evil.example', '/'],
  ['//evil.example', '/'],
  ['/\\evil.example', '/'],
  ['/\t/evil.example', '/'],
  ['/\n/evil.example', '/'],
  ['/\t\\evil.example', '/'],
  ['javascript:alert(1)', '/'],
])('safeNext(%j) → %j', (raw, expected) => {
  expect(safeNext(raw, origin)).toBe(expected);
});
