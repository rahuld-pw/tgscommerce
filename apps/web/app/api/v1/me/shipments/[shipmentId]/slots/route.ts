import { NextResponse } from 'next/server';
import { bookPickupSlot, pickupSlots } from '@gk/core';
import { slotBookInputSchema } from '@gk/validators';
import { handleApiError, parseJson, requireApiUser } from '@/server/api';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';

type Ctx = RouteContext<'/api/v1/me/shipments/[shipmentId]/slots'>;

/** Pickup times for one of the customer's pickup shipments (D-129). */
export async function GET(_: Request, { params }: Ctx) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  try {
    const plan = await pickupSlots(db(), user.userId, (await params).shipmentId);
    return NextResponse.json({ plan });
  } catch (e) {
    return handleApiError(e);
  }
}

export async function POST(req: Request, { params }: Ctx) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  const body = await parseJson(req, slotBookInputSchema);
  if (body instanceof Response) return body;
  try {
    const { shipmentId } = await params;
    await bookPickupSlot(db(), user.userId, shipmentId, body.startsAt);
    return NextResponse.json({ plan: await pickupSlots(db(), user.userId, shipmentId) });
  } catch (e) {
    return handleApiError(e);
  }
}
