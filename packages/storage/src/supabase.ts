import { createClient } from '@supabase/supabase-js';
import { assertValidKey, type StorageProvider } from './types';

/** Supabase Storage (public bucket for catalogue images). Server-side only: uses the service key. */
export function createSupabaseStorage(opts: {
  url: string;
  serviceRoleKey: string;
  bucket: string;
  /** A private bucket (no public URLs) for proof-of-delivery photos. */
  privateBucket: string;
}): StorageProvider {
  const client = createClient(opts.url, opts.serviceRoleKey, { auth: { persistSession: false } });
  const bucket = client.storage.from(opts.bucket);
  const priv = client.storage.from(opts.privateBucket);
  return {
    name: 'supabase',
    async put(key, body, contentType) {
      assertValidKey(key);
      const { error } = await bucket.upload(key, body, {
        contentType,
        upsert: true,
        cacheControl: '31536000',
      });
      if (error) throw new Error(`storage upload failed: ${error.message}`);
    },
    async delete(key) {
      assertValidKey(key);
      await bucket.remove([key]);
    },
    publicUrl(key) {
      assertValidKey(key);
      return bucket.getPublicUrl(key).data.publicUrl;
    },
    async putPrivate(key, body, contentType) {
      assertValidKey(key);
      const { error } = await priv.upload(key, body, { contentType, upsert: false });
      if (error) throw new Error(`storage upload failed: ${error.message}`);
    },
    async readPrivate(key) {
      assertValidKey(key);
      const { data, error } = await priv.download(key);
      if (error || !data) return null;
      return new Uint8Array(await data.arrayBuffer());
    },
  };
}
