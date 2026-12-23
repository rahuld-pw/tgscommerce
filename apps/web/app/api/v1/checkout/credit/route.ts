import { NextResponse } from 'next/server';
import { checkCredit } from '@gk/core';
import { creditCheckInputSchema } from '@gk/validators';
import { apiError, handleApiError, parseJson, requireApiUser } from '@/server/api';
import { creditCheckAllowed } from '@/server/cart';
import { db } from '@/server/db';
import { env } from '@/server/env';

export const dynamic = 'force-dynamic';

/** Balance of a gift card or credit note the signed-in user may spend (D-158). Rate-limited. */
export async function POST(req: Request) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  try {
    const body = await parseJson(req, creditCheckInputSchema);
    if (body instanceof Response) return body;
    if (!(await creditCheckAllowed(user.userId)))
      return apiError(429, 'rate_limited', 'too many gift card attempts; try again later');
    const r = await checkCredit(db(), env().CODE_PEPPER, { code: body.code, userId: user.userId });
    return NextResponse.json(r, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (e) {
    return handleApiError(e);
  }
}
