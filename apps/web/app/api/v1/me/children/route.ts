import { NextResponse } from 'next/server';
import { listChildren, saveChild } from '@gk/core';
import { childInputSchema } from '@gk/validators';
import { handleApiError, parseJson, requireApiUser } from '@/server/api';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';

export async function GET() {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  try {
    return NextResponse.json({ children: await listChildren(db(), user.userId) });
  } catch (e) {
    return handleApiError(e);
  }
}

/** Add a child (at most 8 per account, D-135). */
export async function POST(req: Request) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  const body = await parseJson(req, childInputSchema);
  if (body instanceof Response) return body;
  try {
    const id = await saveChild(db(), user.userId, body);
    const child = (await listChildren(db(), user.userId)).find((c) => c.id === id)!;
    return NextResponse.json({ child }, { status: 201 });
  } catch (e) {
    return handleApiError(e);
  }
}
