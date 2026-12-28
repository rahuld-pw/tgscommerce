import { NextResponse } from 'next/server';
import { deleteAddress, saveAddress } from '@gk/core';
import { addressInputSchema } from '@gk/validators';
import { handleApiError, parseJson, requireApiUser } from '@/server/api';
import { addressDto } from '@/server/cart-view';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';

/** Change a saved address; `isDefault: true` also makes it the default. */
export async function PUT(req: Request, { params }: RouteContext<'/api/v1/addresses/[id]'>) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  const body = await parseJson(req, addressInputSchema);
  if (body instanceof Response) return body;
  try {
    const a = await saveAddress(db(), user.userId, body, (await params).id);
    return NextResponse.json(addressDto(a));
  } catch (e) {
    return handleApiError(e);
  }
}

export async function DELETE(_: Request, { params }: RouteContext<'/api/v1/addresses/[id]'>) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  try {
    await deleteAddress(db(), user.userId, (await params).id);
    return new Response(null, { status: 204 });
  } catch (e) {
    return handleApiError(e);
  }
}
