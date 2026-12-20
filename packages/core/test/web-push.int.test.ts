import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { schema, sql } from '@gk/db';
import {
  getPreferences,
  removeWebPushSubscription,
  saveWebPushSubscription,
  updatePreferences,
  webPushTokens,
} from '../src';
import { db, handle } from './helpers';

afterAll(() => handle.close());

async function newUser(): Promise<string> {
  const id = randomUUID();
  const phone = `+9197${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
  await db.insert(schema.profiles).values({ id, phone, fullName: 'Push Parent' });
  return id;
}

const sub = (endpoint: string, auth = 'YXV0aC1zZWNyZXQ') => ({
  endpoint,
  keys: { p256dh: 'BPp256dh-key_value', auth },
});

describe('web push subscriptions', () => {
  it('saves, refreshes, moves between accounts and removes a browser', async () => {
    const a = await newUser();
    const b = await newUser();
    const endpoint = `https://push.example.test/${randomUUID()}`;

    // An Expo token in the same table must not break the JSON filter.
    await db
      .insert(schema.pushTokens)
      .values({ userId: a, token: `ExponentPushToken[${randomUUID()}]`, platform: 'android' });

    await updatePreferences(db, a, { push: false });
    await saveWebPushSubscription(db, a, sub(endpoint));
    expect(await webPushTokens(db, a)).toEqual([JSON.stringify(sub(endpoint))]);
    expect((await getPreferences(db, a)).push).toBe(true);

    // Same browser with rotated keys: one row, the new one.
    await saveWebPushSubscription(db, a, sub(endpoint, 'bmV3LWF1dGg'));
    expect(await webPushTokens(db, a)).toEqual([JSON.stringify(sub(endpoint, 'bmV3LWF1dGg'))]);

    // Another account signs in on that browser: it moves over.
    await saveWebPushSubscription(db, b, sub(endpoint, 'bmV3LWF1dGg'));
    expect(await webPushTokens(db, a)).toEqual([]);
    expect(await webPushTokens(db, b)).toHaveLength(1);

    // A stranger cannot remove it; the owner can.
    await removeWebPushSubscription(db, a, endpoint);
    expect(await webPushTokens(db, b)).toHaveLength(1);
    await removeWebPushSubscription(db, b, endpoint);
    expect(await webPushTokens(db, b)).toEqual([]);

    const [left] = (await db.execute(sql`
      select count(*)::int as n from push_tokens where user_id = ${a} and platform = 'android'`)) as unknown as {
      n: number;
    }[];
    expect(left!.n).toBe(1);
  });
});
