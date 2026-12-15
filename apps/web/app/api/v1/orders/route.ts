import { NextResponse } from 'next/server';
import { listMyOrders } from '@gk/core';
import { handleApiError, requireApiUser } from '@/server/api';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  try {
    const before = new URL(req.url).searchParams.get('before');
    const orders = await listMyOrders(db(), user.userId, {
      before: before && !Number.isNaN(Date.parse(before)) ? new Date(before) : null,
    });
    return NextResponse.json({ orders }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (e) {
    return handleApiError(e);
  }
}
