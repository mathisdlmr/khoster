import { writeFile } from 'node:fs/promises';
import type { Readable } from 'node:stream';
import type { StorageService } from '../src/storage/storage.service';

/** In-memory stand-in for StorageService (Garage): objects by key. */
export class FakeStorage {
  readonly objects = new Map<string, Buffer>();

  async upload(key: string, body: Readable): Promise<void> {
    const chunks: Buffer[] = [];
    for await (const chunk of body) chunks.push(chunk as Buffer);
    this.objects.set(key, Buffer.concat(chunks));
  }

  async download(key: string, file: string): Promise<void> {
    const object = this.objects.get(key);
    if (!object) throw Object.assign(new Error(`NoSuchKey ${key}`), { name: 'NoSuchKey' });
    await writeFile(file, object);
  }

  async delete(key: string): Promise<void> {
    this.objects.delete(key);
  }

  asService(): StorageService {
    return this as unknown as StorageService;
  }
}
