import { NextResponse } from 'next/server';
import { spinStatus, spinWheel } from '@gk/core';
import { handleApiError, requireApiUser } from '@/server/api';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';
const NO_STORE = { 'Cache-Control': 'private, no-store' };

/** Is the wheel on, its segments, and my prize if I already spun (D-187). */
export async function GET() {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  try {
    return NextResponse.json(await spinStatus(db(), user.userId), { headers: NO_STORE });
  } catch (e) {
    return handleApiError(e);
  }
}

/** Spin once; the server picks the prize. */
export async function POST() {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  try {
    return NextResponse.json(await spinWheel(db(), user.userId), { headers: NO_STORE });
  } catch (e) {
    return handleApiError(e);
  }
}
