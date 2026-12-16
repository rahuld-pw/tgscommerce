import { NextResponse } from 'next/server';
import { getPreferences, updatePreferences } from '@gk/core';
import { preferencesPatchSchema } from '@gk/validators';
import { handleApiError, parseJson, requireApiUser } from '@/server/api';
import { clientInfo } from '@/server/auth';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';

export async function GET() {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  try {
    return NextResponse.json({ preferences: await getPreferences(db(), user.userId) });
  } catch (e) {
    return handleApiError(e);
  }
}

/** Change the signed-in user's notification choices; consent changes are audited. */
export async function PATCH(req: Request) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  const body = await parseJson(req, preferencesPatchSchema);
  if (body instanceof Response) return body;
  try {
    const preferences = await updatePreferences(db(), user.userId, body, await clientInfo());
    return NextResponse.json({ preferences });
  } catch (e) {
    return handleApiError(e);
  }
}
