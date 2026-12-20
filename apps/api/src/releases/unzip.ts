import { type AppType, type RemovedFile, UPLOAD_LIMITS } from '@khoster/contracts';
import { createWriteStream } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { dirname, join, posix, resolve, sep } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import yauzl, { type Entry, type ZipFile } from 'yauzl';

/** The upload is refused: the message is shown to the user as is (French). */
export class InvalidUpload extends Error {}

export type Limits = typeof UPLOAD_LIMITS;

export interface Extracted {
  /** Files kept, relative to `dir`, POSIX separators, sorted. */
  files: string[];
  removed: RemovedFile[];
}

const ALWAYS_REMOVED_DIRS = new Set(['node_modules', '.next', '__MACOSX']);
/** Build outputs: removed from code projects only, they are content in a static site. */
const BUILD_OUTPUT_DIRS = new Set(['dist', 'build']);

/** The folder or file a path is removed with, or undefined if it is kept. */
export function removedAs(path: string, type: AppType): string | undefined {
  const parts = path.split('/');
  // Git refuses a ".git" path component (any case, file or folder): GitHub would reject the tree.
  const gitIndex = parts.findIndex((part) => part.toLowerCase() === '.git');
  if (gitIndex >= 0)
    return gitIndex === parts.length - 1 ? path : `${parts.slice(0, gitIndex + 1).join('/')}/`;
  // Written by the platform: a copy in the zip would choose the type and the image tag.
  if (path === 'khoster.json') return path;
  const dirIndex = parts.findIndex(
    (part, i) => i < parts.length - 1 && ALWAYS_REMOVED_DIRS.has(part),
  );
  if (dirIndex >= 0) return `${parts.slice(0, dirIndex + 1).join('/')}/`;
  if (type !== 'STATIC' && parts.length > 1 && BUILD_OUTPUT_DIRS.has(parts[0]!))
    return `${parts[0]}/`;
  const name = parts.at(-1)!;
  if (name.startsWith('.env') || name === '.DS_Store') return path;
  return undefined;
}

const S_IFMT = 0o170000;
const S_IFLNK = 0o120000;
const isSymlink = (entry: Entry) => ((entry.externalFileAttributes >>> 16) & S_IFMT) === S_IFLNK;
const isDirectory = (entry: Entry) => entry.fileName.endsWith('/');

const open = (file: string) =>
  new Promise<ZipFile>((ok, ko) =>
    yauzl.open(file, { lazyEntries: true, validateEntrySizes: true }, (err, zip) =>
      err ? ko(toInvalid(err)) : ok(zip),
    ),
  );

/** yauzl validates names itself (absolute, "..", backslashes): its refusals are the user's fault. */
function toInvalid(err: Error): Error {
  // "a" and "a/b" both in the zip: one cannot be a file and a folder.
  const code = (err as NodeJS.ErrnoException).code;
  if (code === 'ENOTDIR' || code === 'EEXIST' || code === 'EISDIR') {
    return new InvalidUpload('Le zip contient un fichier et un dossier du même nom.');
  }
  if (/absolute path|invalid relative path|invalid characters/.test(err.message)) {
    return new InvalidUpload('Le zip contient un chemin interdit (absolu ou avec « .. »).');
  }
  if (
    /too many bytes|not enough bytes|invalid .*(signature|size|offset)|unsupported compression/i.test(
      err.message,
    )
  ) {
    return new InvalidUpload('Le zip est corrompu.');
  }
  if (/end of central directory|not a zip|invalid comment length/i.test(err.message)) {
    return new InvalidUpload("Ce fichier n'est pas un zip valide.");
  }
  return err;
}

/** Calls `onEntry` for every entry, one at a time. */
async function eachEntry(file: string, onEntry: (entry: Entry, zip: ZipFile) => Promise<void>) {
  const zip = await open(file);
  try {
    await new Promise<void>((ok, ko) => {
      zip.on('error', (err: Error) => ko(toInvalid(err)));
      zip.on('end', ok);
      zip.on('entry', (entry: Entry) => onEntry(entry, zip).then(() => zip.readEntry(), ko));
      zip.readEntry();
    });
  } finally {
    zip.close();
  }
}

/** A single top-level folder holding everything ("mysite/index.html") is not part of the project. */
async function commonRoot(file: string): Promise<string> {
  const roots = new Set<string>();
  let nested = true;
  await eachEntry(file, async (entry) => {
    if (isDirectory(entry) || entry.fileName.startsWith('__MACOSX/')) return;
    const slash = entry.fileName.indexOf('/');
    if (slash < 0) nested = false;
    roots.add(entry.fileName.slice(0, slash + 1));
  });
  return nested && roots.size === 1 ? [...roots][0]! : '';
}

/**
 * Unzips `file` into `dir`, entry by entry, counting the bytes actually written (headers can lie).
 * Refuses zip-slip paths, symbolic links and anything over the limits; drops the files the platform
 * never pushes (node_modules/, .env...).
 */
export async function extractZip(
  file: string,
  dir: string,
  type: AppType,
  limits: Limits = UPLOAD_LIMITS,
): Promise<Extracted> {
  const root = await commonRoot(file);
  const target = resolve(dir);
  const files = new Set<string>(); // a duplicate entry overwrites the file
  const removed = new Map<string, number>();
  let entries = 0;
  let total = 0;

  await eachEntry(file, async (entry, zip) => {
    if (++entries > limits.files) {
      throw new InvalidUpload(`Le zip contient plus de ${limits.files} fichiers.`);
    }
    if (isSymlink(entry)) {
      throw new InvalidUpload(
        `Le zip contient un lien symbolique (${entry.fileName}), ce n'est pas accepté.`,
      );
    }
    if (isDirectory(entry) || entry.fileName.startsWith('__MACOSX/')) return;
    const path = entry.fileName.slice(root.length);
    const normalized = posix.normalize(path);
    const dest = resolve(target, path);
    // yauzl already refuses these; checked again so that nothing is ever written outside `dir`.
    if (normalized !== path || path.startsWith('/') || !dest.startsWith(target + sep)) {
      throw new InvalidUpload('Le zip contient un chemin interdit (absolu ou avec « .. »).');
    }
    const as = removedAs(path, type);
    if (as) {
      removed.set(as, (removed.get(as) ?? 0) + 1);
      return;
    }

    let size = 0;
    const counter = new Transform({
      transform(chunk: Buffer, _enc, done) {
        size += chunk.length;
        total += chunk.length;
        if (size > limits.fileBytes) {
          return done(new InvalidUpload(`${path} dépasse ${limits.fileBytes / 1024 / 1024} Mo.`));
        }
        if (total > limits.unzippedBytes) {
          return done(
            new InvalidUpload(
              `Le zip décompressé dépasse ${limits.unzippedBytes / 1024 / 1024} Mo.`,
            ),
          );
        }
        done(null, chunk);
      },
    });
    const stream = await new Promise<NodeJS.ReadableStream>((ok, ko) =>
      zip.openReadStream(entry, (err, s) => (err ? ko(toInvalid(err)) : ok(s))),
    );
    await mkdir(dirname(dest), { recursive: true }).catch((err: Error) => {
      throw toInvalid(err);
    });
    await pipeline(stream, counter, createWriteStream(dest)).catch((err: Error) => {
      throw toInvalid(err);
    });
    files.add(path);
  });

  return {
    files: [...files].sort(),
    removed: [...removed]
      .map(([path, count]) => ({ path, files: count }))
      .sort((a, b) => a.path.localeCompare(b.path)),
  };
}

/** One small entry of an in-memory zip (the digest artifact of a build). */
export async function readZipEntry(
  zip: Buffer,
  name: string,
  maxBytes = 64 * 1024,
): Promise<Buffer> {
  const file = await new Promise<ZipFile>((ok, ko) =>
    yauzl.fromBuffer(zip, { lazyEntries: true, validateEntrySizes: true }, (err, z) =>
      err ? ko(err) : ok(z),
    ),
  );
  return new Promise<Buffer>((ok, ko) => {
    file.on('error', ko);
    file.on('end', () => ko(new Error(`${name} not found in the zip`)));
    file.on('entry', (entry: Entry) => {
      if (entry.fileName !== name) return file.readEntry();
      if (entry.uncompressedSize > maxBytes) return ko(new Error(`${name} is too large`));
      file.openReadStream(entry, async (err, stream) => {
        if (err) return ko(err);
        const chunks: Buffer[] = [];
        try {
          for await (const chunk of stream) chunks.push(chunk as Buffer);
          ok(Buffer.concat(chunks));
        } catch (e) {
          ko(e as Error);
        } finally {
          file.close();
        }
      });
    });
    file.readEntry();
  });
}

export const projectPath = (dir: string, file: string) => join(dir, ...file.split('/'));
