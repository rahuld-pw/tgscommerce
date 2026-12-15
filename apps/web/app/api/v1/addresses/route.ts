import { NextResponse } from 'next/server';
import { listAddresses, saveAddress } from '@gk/core';
import { addressInputSchema } from '@gk/validators';
import { handleApiError, parseJson, requireApiUser } from '@/server/api';
import { addressDto } from '@/server/cart-view';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';

export async function GET() {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  try {
    const list = await listAddresses(db(), user.userId);
    return NextResponse.json(
      { addresses: list.map(addressDto) },
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (e) {
    return handleApiError(e);
  }
}

export async function POST(req: Request) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  try {
    const body = await parseJson(req, addressInputSchema);
    if (body instanceof Response) return body;
    const a = await saveAddress(db(), user.userId, body);
    return NextResponse.json(addressDto(a), { status: 201 });
  } catch (e) {
    return handleApiError(e);
  }
}
