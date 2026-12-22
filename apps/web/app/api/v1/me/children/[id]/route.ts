import { NextResponse } from 'next/server';
import { listChildren, removeChild, saveChild } from '@gk/core';
import { childInputSchema } from '@gk/validators';
import { apiError, handleApiError, parseJson, requireApiUser } from '@/server/api';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';

export async function PUT(req: Request, { params }: RouteContext<'/api/v1/me/children/[id]'>) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  const { id } = await params;
  const body = await parseJson(req, childInputSchema);
  if (body instanceof Response) return body;
  try {
    const mine = await listChildren(db(), user.userId);
    if (!mine.some((c) => c.id === id)) return apiError(404, 'not_found', 'child not found');
    await saveChild(db(), user.userId, { ...body, id });
    const child = (await listChildren(db(), user.userId)).find((c) => c.id === id)!;
    return NextResponse.json({ child });
  } catch (e) {
    return handleApiError(e);
  }
}

export async function DELETE(_: Request, { params }: RouteContext<'/api/v1/me/children/[id]'>) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  try {
    await removeChild(db(), user.userId, (await params).id);
    return new Response(null, { status: 204 });
  } catch (e) {
    return handleApiError(e);
  }
}
