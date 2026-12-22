import { NextResponse } from 'next/server';
import { redeemPoints } from '@gk/core';
import { redeemInputSchema } from '@gk/validators';
import { handleApiError, parseJson, requireApiUser } from '@/server/api';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';

/** Turn points into a one-time personal coupon. */
export async function POST(req: Request) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  const body = await parseJson(req, redeemInputSchema);
  if (body instanceof Response) return body;
  try {
    return NextResponse.json(
      { coupon: await redeemPoints(db(), user.userId, body.points) },
      { status: 201 },
    );
  } catch (e) {
    return handleApiError(e);
  }
}
