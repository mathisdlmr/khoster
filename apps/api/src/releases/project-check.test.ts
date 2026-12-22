import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkProject } from './project-check';

describe('checkProject: the required file is missing at the root', () => {
  it('names the folder to zip when the site is one level down', async () => {
    // A parent folder zipped: its single root is stripped, two sites remain side by side.
    const files = [
      'react/index.html',
      'react/package.json',
      'static/about.html',
      'static/index.html',
    ];
    await expect(checkProject('/unused', files, 'STATIC')).rejects.toThrow(
      'Il manque un index.html à la racine du zip. Il y en a un dans « react » : zippe le contenu de ce dossier, pas le dossier qui le contient.',
    );
    await expect(checkProject('/unused', files, 'REACT')).rejects.toThrow('dans « react »');
  });

  it('prefers the shallowest folder', async () => {
    const files = ['a/b/c/index.html', 'site/index.html'];
    await expect(checkProject('/unused', files, 'STATIC')).rejects.toThrow('dans « site »');
  });

  it('keeps the plain message when the file is nowhere', async () => {
    await expect(checkProject('/unused', ['about.html'], 'STATIC')).rejects.toThrow(
      /^Il manque un index\.html à la racine du zip\.$/,
    );
    // "myindex.html" is not an index.html
    await expect(checkProject('/unused', ['x/myindex.html'], 'STATIC')).rejects.toThrow(
      /^Il manque un index\.html à la racine du zip\.$/,
    );
  });
});

describe('checkProject: Next.js routes', () => {
  async function nextProject() {
    const dir = await mkdtemp(join(tmpdir(), 'next-'));
    const pkg = { scripts: { build: 'next build' }, dependencies: { next: '16.0.0' } };
    await writeFile(join(dir, 'package.json'), JSON.stringify(pkg));
    return dir;
  }
  const base = ['package.json', 'package-lock.json', 'next.config.ts'];

  it('refuses a project whose app/ folder came without its files (zip without -r)', async () => {
    await expect(checkProject(await nextProject(), base, 'NEXTJS')).rejects.toThrow(
      /aucun fichier dans app\/ ni dans pages\/.*zip -r/,
    );
  });

  it.each(['app/page.tsx', 'pages/index.tsx', 'src/app/page.tsx', 'src/pages/index.js'])(
    'accepts routes in %s',
    async (route) => {
      await expect(checkProject(await nextProject(), [...base, route], 'NEXTJS')).resolves.toBe(
        undefined,
      );
    },
  );
});
