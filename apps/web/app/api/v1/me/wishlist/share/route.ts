import { NextResponse } from 'next/server';
import { shareWishlist } from '@gk/core';
import { wishlistShareInputSchema } from '@gk/validators';
import { handleApiError, parseJson, requireApiUser } from '@/server/api';
import { db } from '@/server/db';
import { absoluteUrl } from '@/server/seo';

export const dynamic = 'force-dynamic';

/** A share link for one of my lists; family see items and prices only (D-181). */
export async function POST(req: Request) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  const body = await parseJson(req, wishlistShareInputSchema);
  if (body instanceof Response) return body;
  try {
    const { code } = await shareWishlist(db(), user.userId, body.childId ?? null);
    return NextResponse.json(
      { code, url: absoluteUrl(`/w/${code}`) },
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (e) {
    return handleApiError(e);
  }
}
