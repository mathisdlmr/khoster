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
