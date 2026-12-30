import { NextResponse } from 'next/server';
import { reportPosition } from '@gk/core';
import { handleApiError, requireApiUser } from '@/server/api';
import { badId, notFoundResponse } from '@/server/api-fx';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';

/** The delivery person's position while out for delivery (D-205). */
export async function POST(
  req: Request,
  rc: RouteContext<'/api/v1/shipments/[shipmentId]/position'>,
) {
  const { shipmentId } = await rc.params;
  if (badId(shipmentId)) return notFoundResponse();
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  try {
    const body: unknown = await req.json().catch(() => ({}));
    const r = await reportPosition(db(), user.userId, shipmentId, body as never);
    return NextResponse.json({ ok: true, saved: r.saved });
  } catch (e) {
    return handleApiError(e);
  }
}
