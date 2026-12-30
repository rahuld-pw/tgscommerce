import { NextResponse } from 'next/server';
import { liveTracking } from '@gk/core';
import { handleApiError, requireApiUser } from '@/server/api';
import { badId, notFoundResponse } from '@/server/api-fx';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';

/** Where my delivery is now, while it is out for delivery (D-205). Never cached. */
export async function GET(_: Request, rc: RouteContext<'/api/v1/me/shipments/[shipmentId]/live'>) {
  const { shipmentId } = await rc.params;
  if (badId(shipmentId)) return notFoundResponse();
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  try {
    const live = await liveTracking(db(), user.userId, shipmentId);
    return NextResponse.json(live, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (e) {
    return handleApiError(e);
  }
}
