import { NextResponse } from 'next/server';
import { myPreorders } from '@gk/core';
import { handleApiError, requireApiUser } from '@/server/api';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';

export async function GET() {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  try {
    return NextResponse.json({ preorders: await myPreorders(db(), user.userId) });
  } catch (e) {
    return handleApiError(e);
  }
}
