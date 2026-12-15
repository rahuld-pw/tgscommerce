import { NextResponse } from 'next/server';
import { resolveAvailability } from '@gk/core';
import { availabilityRequestSchema } from '@gk/validators';
import { handleApiError, parseJson } from '@/server/api';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';

/** Fulfilment options (pickup + delivery) for items at a pincode. */
export async function POST(req: Request) {
  try {
    const body = await parseJson(req, availabilityRequestSchema);
    if (body instanceof Response) return body;
    return NextResponse.json(await resolveAvailability(db(), body.items, body.pincode));
  } catch (e) {
    return handleApiError(e);
  }
}
