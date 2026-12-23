import { NextResponse } from 'next/server';
import { bookDeliverySlot, deliverySlots } from '@gk/core';
import { slotBookInputSchema } from '@gk/validators';
import { handleApiError, parseJson, requireApiUser } from '@/server/api';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';

type Ctx = RouteContext<'/api/v1/me/shipments/[shipmentId]/delivery-slots'>;

/** Delivery windows for one of the customer's own-delivery shipments (D-165). */
export async function GET(_: Request, { params }: Ctx) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  try {
    const plan = await deliverySlots(db(), user.userId, (await params).shipmentId);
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
    await bookDeliverySlot(db(), user.userId, shipmentId, body.startsAt);
    return NextResponse.json({ plan: await deliverySlots(db(), user.userId, shipmentId) });
  } catch (e) {
    return handleApiError(e);
  }
}
