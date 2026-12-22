import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { binaryFileCount } from './push-release';

it('counts as binary the files that would cost a createBlob call each', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'blobs-'));
  await writeFile(join(dir, 'index.html'), '<h1>hello</h1>');
  await writeFile(join(dir, 'logo.png'), Buffer.from([0x89, 0x50, 0x00, 0x47]));
  await writeFile(join(dir, 'big.txt'), 'a'.repeat(200_000));
  expect(await binaryFileCount(dir, ['index.html', 'logo.png', 'big.txt'])).toBe(2);
});
