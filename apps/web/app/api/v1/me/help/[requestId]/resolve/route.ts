import { NextResponse } from 'next/server';
import { resolveMyHelpRequest } from '@gk/core';
import { apiError, handleApiError, requireApiUser } from '@/server/api';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';

/** Mark my help request as solved (D-174). */
export async function POST(_: Request, ctx: RouteContext<'/api/v1/me/help/[requestId]/resolve'>) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  const { requestId } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(requestId)) return apiError(404, 'not_found');
  try {
    await resolveMyHelpRequest(db(), user.userId, requestId);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return handleApiError(e);
  }
}
