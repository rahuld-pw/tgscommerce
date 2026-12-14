import { randomUUID } from 'node:crypto';
import { schema, sql } from '@gk/db';
import {
  ALLOWED_IMAGE_TYPES,
  MAX_IMAGE_BYTES,
  sniffImageType,
  type StorageProvider,
} from '@gk/storage';
import { invalid, notFound } from '../errors';
import { type AdminContext, adminTx } from './tx';

export interface ImageUpload {
  productId: string;
  skuId?: string | null;
  bytes: Uint8Array;
  alt?: string;
}

/**
 * Store an uploaded product image. The type comes from the file's magic bytes (never the
 * client's Content-Type). The object is written first; if the DB insert fails it is removed.
 */
export async function addProductImage(
  ctx: AdminContext,
  storage: StorageProvider,
  upload: ImageUpload,
) {
  if (upload.bytes.byteLength === 0) throw invalid('empty file');
  if (upload.bytes.byteLength > MAX_IMAGE_BYTES) throw invalid('image too large (max 5 MB)');
  const type = sniffImageType(upload.bytes);
  if (!type) throw invalid('unsupported image type (JPEG, PNG, WebP or AVIF)');
  const key = `products/${upload.productId}/${randomUUID()}.${ALLOWED_IMAGE_TYPES[type]}`;
  const alt = (upload.alt ?? '').trim().slice(0, 200);

  // Check permissions + existence before writing anything to storage.
  await adminTx(ctx, 'catalog.write', async (tx) => {
    const [p] = await tx
      .select({ id: schema.products.id })
      .from(schema.products)
      .where(sql`${schema.products.id} = ${upload.productId}`);
    if (!p) throw notFound('product');
  });
  await storage.put(key, upload.bytes, type);
  try {
    return await adminTx(ctx, 'catalog.write', async (tx, audit) => {
      if (upload.skuId) {
        const [s] = await tx
          .select({ id: schema.skus.id })
          .from(schema.skus)
          .where(
            sql`${schema.skus.id} = ${upload.skuId} and ${schema.skus.productId} = ${upload.productId}`,
          );
        if (!s) throw invalid('SKU does not belong to this product');
      }
      const [{ next } = { next: 0 }] = (await tx.execute(
        sql`select coalesce(max(sort) + 1, 0)::int as next from product_images where product_id = ${upload.productId}`,
      )) as unknown as { next: number }[];
      const [row] = await tx
        .insert(schema.productImages)
        .values({
          productId: upload.productId,
          skuId: upload.skuId ?? null,
          storageKey: key,
          alt,
          sort: next,
        })
        .returning();
      await audit({
        action: 'product_image.add',
        entityType: 'product',
        entityId: upload.productId,
        after: row,
      });
      return { ...row!, url: storage.publicUrl(key) };
    });
  } catch (e) {
    await storage.delete(key).catch(() => undefined);
    throw e;
  }
}

export async function removeProductImage(
  ctx: AdminContext,
  storage: StorageProvider,
  imageId: string,
) {
  const row = await adminTx(ctx, 'catalog.write', async (tx, audit) => {
    const [r] = await tx
      .delete(schema.productImages)
      .where(sql`${schema.productImages.id} = ${imageId}`)
      .returning();
    if (!r) throw notFound('image');
    await audit({
      action: 'product_image.remove',
      entityType: 'product',
      entityId: r.productId,
      before: r,
    });
    return r;
  });
  // Delete the object after commit; an orphaned object is harmless, a dangling row is not.
  await storage.delete(row.storageKey).catch(() => undefined);
}

/** Set image order: `imageIds` must be exactly the product's images. */
export async function reorderProductImages(
  ctx: AdminContext,
  productId: string,
  imageIds: string[],
) {
  await adminTx(ctx, 'catalog.write', async (tx, audit) => {
    const rows = await tx
      .select({ id: schema.productImages.id })
      .from(schema.productImages)
      .where(sql`${schema.productImages.productId} = ${productId}`);
    const current = new Set(rows.map((r) => r.id));
    if (current.size !== imageIds.length || !imageIds.every((id) => current.has(id)))
      throw invalid('image list does not match');
    for (const [i, id] of imageIds.entries()) {
      await tx
        .update(schema.productImages)
        .set({ sort: i })
        .where(sql`${schema.productImages.id} = ${id}`);
    }
    await audit({
      action: 'product_image.reorder',
      entityType: 'product',
      entityId: productId,
      after: { imageIds },
    });
  });
}
