import { NextResponse } from 'next/server';
import { replyToHelpRequest } from '@gk/core';
import { helpReplySchema } from '@gk/validators';
import { apiError, handleApiError, parseJson, requireApiUser } from '@/server/api';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';

/** Write again on my help request (D-174). */
export async function POST(
  req: Request,
  ctx: RouteContext<'/api/v1/me/help/[requestId]/messages'>,
) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  const { requestId } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(requestId)) return apiError(404, 'not_found');
  const body = await parseJson(req, helpReplySchema);
  if (body instanceof Response) return body;
  try {
    await replyToHelpRequest(db(), user.userId, requestId, body.message);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return handleApiError(e);
  }
}
