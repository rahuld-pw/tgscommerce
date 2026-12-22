import { booklistDetail } from '@gk/core';
import { booklistDetailQuerySchema, uuidSchema } from '@gk/validators';
import { apiError, handleApiError, parseQuery, publicJson } from '@/server/api';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';

/** One published list with prices and, given `?pincode=`, availability per line. */
export async function GET(req: Request, { params }: RouteContext<'/api/v1/booklists/[id]'>) {
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) return apiError(404, 'not_found', 'booklist not found');
  const q = parseQuery(new URL(req.url), booklistDetailQuerySchema);
  if (q instanceof Response) return q;
  try {
    const booklist = await booklistDetail(db(), id, { pincode: q.pincode ?? null });
    if (!booklist) return apiError(404, 'not_found', 'booklist not found');
    return publicJson({ booklist });
  } catch (e) {
    return handleApiError(e);
  }
}
