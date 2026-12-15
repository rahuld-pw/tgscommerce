import { shipmentDetail } from '@gk/core';
import { sniffImageType } from '@gk/storage';
import { apiError, requireApiUser } from '@/server/api';
import { db } from '@/server/db';
import { storage } from '@/server/services';

export const dynamic = 'force-dynamic';

const KEY = /^pod\/([0-9a-f-]{36})\/[0-9a-f-]{36}\.(jpg|png|webp|avif)$/;

/**
 * Delivery proof and open-box photos. Private: only people who can open the shipment (its
 * store's staff, its agent, admins) get the bytes; never cached by shared caches.
 */
export async function GET(_req: Request, ctx: RouteContext<'/api/v1/proofs/[...key]'>) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  const key = (await ctx.params).key.join('/');
  const m = KEY.exec(key);
  if (!m) return apiError(404, 'not_found');
  try {
    const view = await shipmentDetail(db(), user, m[1]!);
    if (!view.as.some((r) => ['staff', 'agent', 'admin'].includes(r)))
      return apiError(404, 'not_found');
  } catch {
    return apiError(404, 'not_found');
  }
  const bytes = await storage().readPrivate(key);
  const type = bytes && sniffImageType(bytes);
  if (!bytes || !type) return apiError(404, 'not_found');
  return new Response(new Blob([bytes as BlobPart], { type }), {
    headers: {
      'Content-Type': type,
      'Cache-Control': 'private, no-store',
      'Content-Security-Policy': "default-src 'none'",
    },
  });
}
