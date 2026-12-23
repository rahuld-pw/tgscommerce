import { NextResponse } from 'next/server';
import { myStockAlerts, watchStock } from '@gk/core';
import { stockAlertInputSchema } from '@gk/validators';
import { handleApiError, parseJson, requireApiUser } from '@/server/api';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';
const NO_STORE = { 'Cache-Control': 'private, no-store' };

/** Items I am waiting for (D-168). */
export async function GET() {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  try {
    return NextResponse.json(
      { alerts: await myStockAlerts(db(), user.userId) },
      { headers: NO_STORE },
    );
  } catch (e) {
    return handleApiError(e);
  }
}

/** Wait for a sold-out item at my pincode. */
export async function POST(req: Request) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  const body = await parseJson(req, stockAlertInputSchema);
  if (body instanceof Response) return body;
  try {
    return NextResponse.json(await watchStock(db(), user.userId, body), { headers: NO_STORE });
  } catch (e) {
    return handleApiError(e);
  }
}
