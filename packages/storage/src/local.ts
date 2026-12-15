import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { assertValidKey, type StorageProvider } from './types';

/** Development adapter: files on local disk, served by the web app's /api/v1/media route. */
export function createLocalStorage(opts: {
  dir: string;
  /** Private objects live outside `dir`, so the public media route can never reach them. */
  privateDir?: string;
  publicBasePath?: string;
}): StorageProvider & {
  read(key: string): Promise<Uint8Array | null>;
} {
  const base = path.resolve(opts.dir);
  const privateBase = path.resolve(opts.privateDir ?? `${opts.dir}-private`);
  const resolveIn = (root: string, key: string) => {
    assertValidKey(key);
    const full = path.resolve(root, key);
    if (!full.startsWith(root + path.sep)) throw new Error('invalid storage key');
    return full;
  };
  const resolveKey = (key: string) => resolveIn(base, key);
  const readFrom = async (full: string) => {
    try {
      return new Uint8Array(await readFile(full));
    } catch {
      return null;
    }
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
      return readFrom(resolveKey(key));
    },
    async putPrivate(key, body) {
      const full = resolveIn(privateBase, key);
      await mkdir(path.dirname(full), { recursive: true });
      await writeFile(full, body);
    },
    async readPrivate(key) {
      return readFrom(resolveIn(privateBase, key));
    },
  };
}
