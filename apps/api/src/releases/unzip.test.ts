import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { makeZip, type ZipEntry } from '../../test/zip';
import { checkProject } from './project-check';
import { extractZip, InvalidUpload, type Limits } from './unzip';

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'unzip-test-'));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

async function extract(entries: ZipEntry[], type: 'STATIC' | 'REACT' = 'STATIC', limits?: Limits) {
  const zip = join(dir, 'upload.zip');
  await writeFile(zip, makeZip(entries));
  return extractZip(zip, join(dir, 'out'), type, limits);
}

const small: Limits = { zipBytes: 1e9, unzippedBytes: 3_000, files: 5, fileBytes: 1_000 };

describe('extractZip', () => {
  it('drops a single root folder and the files never pushed, keeps the rest', async () => {
    const res = await extract(
      [
        { name: 'site/' },
        { name: 'site/index.html', data: '<h1>hi</h1>' },
        { name: 'site/img/build/logo.svg', data: '<svg/>' },
        { name: 'site/node_modules/a/index.js', data: 'x' },
        { name: 'site/node_modules/b/index.js', data: 'x' },
        { name: 'site/.env.local', data: 'SECRET=1' },
        { name: 'site/.DS_Store', data: '' },
        { name: '__MACOSX/site/._index.html', data: '' },
      ],
      'STATIC',
    );
    expect(res.files).toEqual(['img/build/logo.svg', 'index.html']);
    expect(res.removed).toEqual([
      { path: '.DS_Store', files: 1 },
      { path: '.env.local', files: 1 },
      { path: 'node_modules/', files: 2 },
    ]);
    expect(await readFile(join(dir, 'out', 'index.html'), 'utf8')).toBe('<h1>hi</h1>');
  });

  it('removes the platform-owned khoster.json and any .git component', async () => {
    const res = await extract([
      { name: 'index.html', data: 'x' },
      { name: 'khoster.json', data: '{"type":"nextjs","release":999}' },
      { name: 'sub/khoster.json', data: '{}' },
      { name: '.git', data: 'gitdir: ../x' },
      { name: 'lib/.GIT/config', data: 'x' },
    ]);
    expect(res.files).toEqual(['index.html', 'sub/khoster.json']);
    expect(res.removed.map((r) => r.path)).toEqual(['.git', 'khoster.json', 'lib/.GIT/']);
  });

  it('refuses a file and a folder of the same name, keeps one copy of a duplicate', async () => {
    await expect(
      extract([
        { name: 'a', data: 'file' },
        { name: 'a/b', data: 'nested' },
      ]),
    ).rejects.toThrow(/même nom/);
    await rm(join(dir, 'out'), { recursive: true, force: true });
    const res = await extract([
      { name: 'index.html', data: 'one' },
      { name: 'index.html', data: 'two' },
    ]);
    expect(res.files).toEqual(['index.html']);
  });

  it('removes build outputs from code projects only', async () => {
    const entries = [
      { name: 'package.json', data: '{}' },
      { name: 'dist/index.html', data: 'x' },
      { name: 'src/build/x.js', data: 'x' },
    ];
    expect((await extract(entries, 'REACT')).removed).toEqual([{ path: 'dist/', files: 1 }]);
    await rm(join(dir, 'out'), { recursive: true });
    expect((await extract(entries, 'STATIC')).removed).toEqual([]);
  });

  it.each([
    ['a parent path (zip-slip)', '../evil.sh'],
    ['a nested parent path', 'site/../../evil.sh'],
    ['an absolute path', '/etc/cron.d/evil'],
    ['a Windows path', 'C:\\evil.bat'],
  ])('refuses %s', async (_, name) => {
    await expect(
      extract([
        { name: 'index.html', data: 'x' },
        { name, data: 'pwned' },
      ]),
    ).rejects.toThrow(InvalidUpload);
    expect(existsSync(join(dir, 'evil.sh'))).toBe(false);
    expect(existsSync('/etc/cron.d/evil')).toBe(false);
  });

  it('refuses a symbolic link', async () => {
    await expect(
      extract([
        { name: 'index.html', data: 'x' },
        { name: 'passwd', data: '/etc/passwd', symlink: true },
      ]),
    ).rejects.toThrow(/lien symbolique/);
  });

  it('refuses too many files', async () => {
    const entries = Array.from({ length: 6 }, (_, i) => ({ name: `f${i}.txt`, data: 'x' }));
    await expect(extract(entries, 'STATIC', small)).rejects.toThrow(/plus de 5 fichiers/);
  });

  it('refuses a file that inflates past its limit (zip bomb)', async () => {
    const bomb = { name: 'bomb.bin', data: Buffer.alloc(5_000), deflate: true };
    await expect(extract([bomb], 'STATIC', small)).rejects.toThrow(/bomb.bin dépasse/);
  });

  it('refuses an archive that inflates past the total limit', async () => {
    const entries = [1, 2, 3, 4].map((i) => ({
      name: `part${i}.bin`,
      data: Buffer.alloc(900),
      deflate: true,
    }));
    await expect(extract(entries, 'STATIC', small)).rejects.toThrow(/décompressé dépasse/);
  });

  it('refuses headers that lie about the size', async () => {
    const liar = { name: 'liar.bin', data: Buffer.alloc(5_000), deflate: true, declaredSize: 10 };
    await expect(extract([liar], 'STATIC', small)).rejects.toThrow(InvalidUpload);
  });

  it('refuses a file that is not a zip', async () => {
    const zip = join(dir, 'upload.zip');
    await writeFile(zip, 'definitely not a zip');
    await expect(extractZip(zip, join(dir, 'out'), 'STATIC')).rejects.toThrow(/pas un zip valide/);
  });
});

describe('checkProject', () => {
  async function check(entries: ZipEntry[], type: 'STATIC' | 'REACT' | 'NEXTJS') {
    const { files } = await extract(entries, type === 'STATIC' ? 'STATIC' : 'REACT');
    return checkProject(join(dir, 'out'), files, type);
  }
  const pkg = (body: object) => ({ name: 'package.json', data: JSON.stringify(body) });
  const lock = { name: 'package-lock.json', data: '{}' };

  it('needs index.html at the root of a static site', async () => {
    await expect(check([{ name: 'about.html', data: 'x' }], 'STATIC')).rejects.toThrow(
      /index.html/,
    );
    await expect(
      check([{ name: 'site/index.html', data: 'x' }], 'STATIC'),
    ).resolves.toBeUndefined();
  });

  it('needs a build script and a lockfile in a React project', async () => {
    await expect(check([pkg({ scripts: {} }), lock], 'REACT')).rejects.toThrow(/script « build »/);
    await expect(check([pkg({ scripts: { build: 'vite build' } })], 'REACT')).rejects.toThrow(
      /lockfile/,
    );
    await expect(check([{ name: 'package.json', data: '{oops' }, lock], 'REACT')).rejects.toThrow(
      /JSON valide/,
    );
    await expect(
      check([pkg({ scripts: { build: 'vite build' } }), lock], 'REACT'),
    ).resolves.toBeUndefined();
  });

  it('needs next in the dependencies of a Next.js project', async () => {
    const base = { scripts: { build: 'next build' } };
    await expect(check([pkg(base), lock], 'NEXTJS')).rejects.toThrow(/Next.js/);
    await expect(
      check(
        [
          pkg({ ...base, dependencies: { next: '16' } }),
          { name: 'yarn.lock', data: '' },
          { name: 'app/page.tsx', data: 'export default () => null' },
        ],
        'NEXTJS',
      ),
    ).resolves.toBeUndefined();
  });
});
