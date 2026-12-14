import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { assertValidKey, type StorageProvider } from './types';

/** Development adapter: files on local disk, served by the web app's /api/v1/media route. */
export function createLocalStorage(opts: {
  dir: string;
  publicBasePath?: string;
}): StorageProvider & {
  read(key: string): Promise<Uint8Array | null>;
} {
  const base = path.resolve(opts.dir);
  const resolveKey = (key: string) => {
    assertValidKey(key);
    const full = path.resolve(base, key);
    if (!full.startsWith(base + path.sep)) throw new Error('invalid storage key');
    return full;
  };
  return {
    name: 'local',
    async put(key, body) {
      const full = resolveKey(key);
      await mkdir(path.dirname(full), { recursive: true });
      await writeFile(full, body);
    },
    async delete(key) {
      await rm(resolveKey(key), { force: true });
    },
    publicUrl(key) {
      assertValidKey(key);
      return `${opts.publicBasePath ?? '/api/v1/media'}/${key}`;
    },
    async read(key) {
      try {
        return new Uint8Array(await readFile(resolveKey(key)));
      } catch {
        return null;
      }
    },
  };
}
