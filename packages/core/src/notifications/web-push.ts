import { type Database, schema, sql, withUserContext } from '@gk/db';
import type { WebPushSubscriptionInput } from '@gk/validators';
import { updatePreferences } from './preferences';

// CASE keeps Postgres from casting app tokens (not JSON) while filtering.
const endpointOf = sql`(case when ${schema.pushTokens.platform} = 'web' then (${schema.pushTokens.token})::jsonb ->> 'endpoint' end)`;

/**
 * Browser subscriptions live in `push_tokens` next to the app's Expo tokens: platform `web`,
 * token = the subscription JSON (D-107). The outbox sender sends them through Web Push.
 */
export const webPushToken = (s: WebPushSubscriptionInput) =>
  JSON.stringify({ endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth } });

/**
 * Save this browser for the signed-in user and turn on push updates (the user just asked for
 * them). An endpoint registered before, by this or another account, is replaced.
 */
export async function saveWebPushSubscription(
  db: Database,
  userId: string,
  sub: WebPushSubscriptionInput,
  meta: { ip?: string | null; userAgent?: string | null } = {},
): Promise<void> {
  const token = webPushToken(sub);
  // Rows of another account are not visible under RLS, so the old ones go on the owner pool.
  await db.execute(sql`
    delete from ${schema.pushTokens}
     where ${endpointOf} = ${sub.endpoint} and token <> ${token}`);
  await db.execute(sql`
    delete from ${schema.pushTokens} where token = ${token} and user_id <> ${userId}`);
  await withUserContext(db, { userId }, (tx) =>
    tx
      .insert(schema.pushTokens)
      .values({ userId, token, platform: 'web' })
      .onConflictDoUpdate({ target: schema.pushTokens.token, set: { lastSeenAt: sql`now()` } }),
  );
  await updatePreferences(db, userId, { push: true }, meta);
}

/** Forget this browser (notifications turned off here). */
export async function removeWebPushSubscription(
  db: Database,
  userId: string,
  endpoint: string,
): Promise<void> {
  await withUserContext(db, { userId }, (tx) =>
    tx.execute(sql`
      delete from ${schema.pushTokens}
       where user_id = ${userId} and ${endpointOf} = ${endpoint}`),
  );
}

/** The user's browser subscriptions (for the test notification). */
export async function webPushTokens(db: Database, userId: string): Promise<string[]> {
  const rows = await withUserContext(db, { userId }, (tx) =>
    tx
      .select({ token: schema.pushTokens.token })
      .from(schema.pushTokens)
      .where(
        sql`${schema.pushTokens.userId} = ${userId} and ${schema.pushTokens.platform} = 'web'`,
      ),
  );
  return rows.map((r) => r.token);
}
