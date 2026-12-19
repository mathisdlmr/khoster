import { expect, it } from 'vitest';
import { safeNext } from './redirect';

it.each([
  ['/admin/users', '/admin/users'],
  ['/apps?tab=logs', '/apps?tab=logs'],
  [null, '/'],
  ['', '/'],
  ['https://evil.example', '/'],
  ['//evil.example', '/'],
  ['/\\evil.example', '/'],
  ['javascript:alert(1)', '/'],
])('safeNext(%j) → %j', (raw, expected) => {
  expect(safeNext(raw)).toBe(expected);
});
