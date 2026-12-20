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
  if (type === 'STATIC') {
    if (!has('index.html')) throw new InvalidUpload('Il manque un index.html à la racine du zip.');
    return;
  }
  if (!has('package.json'))
    throw new InvalidUpload('Il manque un package.json à la racine du zip.');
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
}
