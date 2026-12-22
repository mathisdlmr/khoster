import type { AppType } from '@khoster/contracts';
import { readFile } from 'node:fs/promises';
import { projectPath, InvalidUpload } from './unzip';

const LOCKFILES = ['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock'];

interface PackageJson {
  scripts?: Record<string, unknown>;
  dependencies?: Record<string, unknown>;
  devDependencies?: Record<string, unknown>;
}

/** The zip must match the app type (docs/specs/03-build-pipeline.md, "Validation"). */
export async function checkProject(dir: string, files: string[], type: AppType): Promise<void> {
  const has = (file: string) => files.includes(file);
  const required = type === 'STATIC' ? 'index.html' : 'package.json';
  if (!has(required)) throw new InvalidUpload(missingAtRoot(required, files));
  if (type === 'STATIC') return;
  let pkg: PackageJson;
  try {
    pkg = JSON.parse(await readFile(projectPath(dir, 'package.json'), 'utf8')) as PackageJson;
  } catch {
    throw new InvalidUpload("Le package.json n'est pas un JSON valide.");
  }
  if (typeof pkg.scripts?.build !== 'string') {
    throw new InvalidUpload('Le package.json doit avoir un script « build ».');
  }
  if (!LOCKFILES.some(has)) {
    throw new InvalidUpload(
      'Il manque le lockfile (package-lock.json, pnpm-lock.yaml ou yarn.lock) : il fixe les versions installées au build.',
    );
  }
  if (type === 'NEXTJS' && !pkg.dependencies?.next && !pkg.devDependencies?.next) {
    throw new InvalidUpload(
      "« next » n'est pas dans les dépendances : ce n'est pas un projet Next.js.",
    );
  }
  // A zip made without recursion (`zip x.zip *`) keeps the folders but not their files.
  if (
    type === 'NEXTJS' &&
    !files.some((file) => NEXT_ROUTE_DIRS.some((dir) => file.startsWith(dir)))
  ) {
    throw new InvalidUpload(
      "Il n'y a aucun fichier dans app/ ni dans pages/ (ou src/app/, src/pages/). Si ton projet en a, ils manquent au zip : compresse le dossier avec tout son contenu (zip -r, ou « Compresser » depuis l'explorateur).",
    );
  }
}

/** Where Next.js looks for routes: without one of them, `next build` fails. */
const NEXT_ROUTE_DIRS = ['app/', 'pages/', 'src/app/', 'src/pages/'];

/** Points to the folder to zip when the file is only found deeper (a parent folder was zipped). */
function missingAtRoot(name: string, files: string[]): string {
  const message = `Il manque un ${name} à la racine du zip.`;
  const nested = files
    .filter((file) => file.endsWith(`/${name}`))
    .sort((a, b) => a.split('/').length - b.split('/').length)[0];
  if (!nested) return message;
  const folder = nested.slice(0, -name.length - 1);
  return `${message} Il y en a un dans « ${folder} » : zippe le contenu de ce dossier, pas le dossier qui le contient.`;
}
