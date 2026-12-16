import { NextResponse } from 'next/server';
import { schema, sql, withUserContext } from '@gk/db';
import { pushTokenRequestSchema } from '@gk/validators';
import { handleApiError, parseJson, requireApiUser } from '@/server/api';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';

/**
 * Register this device's Expo push token for the signed-in user (RLS: own rows). A token that
 * moved to another account (shared phone) is taken over by the new user (D-086).
 */
export async function POST(req: Request) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  const body = await parseJson(req, pushTokenRequestSchema);
  if (body instanceof Response) return body;
  try {
    // The previous owner's row is not visible under RLS, so it is cleared on the owner pool.
    await db()
      .delete(schema.pushTokens)
      .where(
        sql`${schema.pushTokens.token} = ${body.token} and ${schema.pushTokens.userId} <> ${user.userId}`,
      );
    await withUserContext(db(), { userId: user.userId }, (tx) =>
      tx
        .insert(schema.pushTokens)
        .values({ userId: user.userId, token: body.token, platform: body.platform })
        .onConflictDoUpdate({
          target: schema.pushTokens.token,
          set: { platform: body.platform, lastSeenAt: sql`now()` },
        }),
    );
    return new NextResponse(null, { status: 204 });
  } catch (e) {
    return handleApiError(e);
  }
}

/** Forget this device's token (sign-out or notifications turned off). */
export async function DELETE(req: Request) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  const body = await parseJson(req, pushTokenRequestSchema.pick({ token: true }));
  if (body instanceof Response) return body;
  try {
    await withUserContext(db(), { userId: user.userId }, (tx) =>
      tx.delete(schema.pushTokens).where(sql`${schema.pushTokens.token} = ${body.token}`),
    );
    return new NextResponse(null, { status: 204 });
  } catch (e) {
    return handleApiError(e);
  }
}
