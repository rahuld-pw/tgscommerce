import { NextResponse } from 'next/server';
import { myQueueToken, takeQueueToken } from '@gk/core';
import { handleApiError, requireApiUser } from '@/server/api';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';

type Ctx = RouteContext<'/api/v1/me/shipments/[shipmentId]/queue-token'>;

/** My queue token today for a ready pickup (D-164). */
export async function GET(_: Request, { params }: Ctx) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  try {
    const token = await myQueueToken(db(), {
      userId: user.userId,
      shipmentId: (await params).shipmentId,
    });
    return NextResponse.json({ token });
  } catch (e) {
    return handleApiError(e);
  }
}

/** Take a token at the store (returns the same one while it is live). */
export async function POST(_: Request, { params }: Ctx) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  try {
    const token = await takeQueueToken(db(), {
      userId: user.userId,
      shipmentId: (await params).shipmentId,
    });
    return NextResponse.json({ token });
  } catch (e) {
    return handleApiError(e);
  }
}
