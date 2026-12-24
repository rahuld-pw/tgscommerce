import { NextResponse } from 'next/server';
import { booklistShare } from '@gk/core';
import { handleApiError } from '@/server/api';
import { currentUser } from '@/server/auth';
import { siteBrand } from '@/server/brand';
import { db } from '@/server/db';
import { env } from '@/server/env';
import { classesReady } from '@/server/classes';

export const dynamic = 'force-dynamic';

/** WhatsApp link and message for a class list; signed in, the link carries your invite code (D-169). */
export async function GET(_: Request, { params }: RouteContext<'/api/v1/booklists/[id]/share'>) {
  await classesReady();
  const { id } = await params;
  try {
    const user = await currentUser();
    const share = await booklistShare(db(), id, {
      appUrl: env().APP_URL,
      shop: (await siteBrand()).name,
      userId: user?.userId ?? null,
    });
    return NextResponse.json(share, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (e) {
    return handleApiError(e);
  }
}
