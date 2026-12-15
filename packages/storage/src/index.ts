import path from 'node:path';
import { createLocalStorage } from './local';
import { createSupabaseStorage } from './supabase';
import type { StorageProvider } from './types';

export * from './types';
export { createLocalStorage } from './local';
export { createSupabaseStorage } from './supabase';

export interface StorageEnv {
  STORAGE_PROVIDER?: string;
  STORAGE_LOCAL_DIR?: string;
  STORAGE_BUCKET?: string;
  STORAGE_PRIVATE_BUCKET?: string;
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
}

export function createStorage(env: StorageEnv, repoRoot: string): StorageProvider {
  if (env.STORAGE_PROVIDER === 'supabase') {
    if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY)
      throw new Error(
        'SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required for STORAGE_PROVIDER=supabase',
      );
    return createSupabaseStorage({
      url: env.SUPABASE_URL,
      serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY,
      bucket: env.STORAGE_BUCKET ?? 'catalog',
      privateBucket: env.STORAGE_PRIVATE_BUCKET ?? 'private',
    });
  }
  const dir = path.resolve(repoRoot, env.STORAGE_LOCAL_DIR ?? '.storage');
  return createLocalStorage({ dir, privateDir: `${dir}-private` });
}
