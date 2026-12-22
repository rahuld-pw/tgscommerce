import { NextResponse } from 'next/server';
import { createPreorder, myPreorders } from '@gk/core';
import { preorderInputSchema } from '@gk/validators';
import { handleApiError, parseJson, requireApiUser } from '@/server/api';
import { db } from '@/server/db';
import { sendSoon } from '@/server/services';

export const dynamic = 'force-dynamic';

/** Pre-order a list for a child (no payment, no stock held; D-128). */
export async function POST(
  req: Request,
  { params }: RouteContext<'/api/v1/booklists/[id]/preorder'>,
) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  const { id } = await params;
  const body = await parseJson(req, preorderInputSchema);
  if (body instanceof Response) return body;
  try {
    const preorderId = await createPreorder(db(), user.userId, {
      booklistId: id,
      skuIds: body.skuIds?.length ? body.skuIds : null,
      studentId: body.studentId ?? null,
    });
    sendSoon();
    const preorder = (await myPreorders(db(), user.userId)).find((p) => p.id === preorderId)!;
    return NextResponse.json({ preorder }, { status: 201 });
  } catch (e) {
    return handleApiError(e);
  }
}
