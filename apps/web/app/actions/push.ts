'use server';

import { removeWebPushSubscription, saveWebPushSubscription, webPushTokens } from '@gk/core';
import { logger } from '@gk/logger';
import { createWebPush, webPushEnabled } from '@gk/notifications';
import { webPushSubscriptionSchema } from '@gk/validators';
import { t } from '@/lib/i18n';
import { clientInfo, currentUser } from '@/server/auth';
import { db } from '@/server/db';
import { providers } from '@/server/services';

type Result = { ok: boolean; message: string };

/** Save this browser's push subscription for the signed-in user (D-107). */
export async function saveWebPushAction(input: unknown): Promise<Result> {
  const user = await currentUser();
  if (!user) return { ok: false, message: t.push.failed };
  const sub = webPushSubscriptionSchema.safeParse(input);
  if (!sub.success) return { ok: false, message: t.push.failed };
  await saveWebPushSubscription(db(), user.userId, sub.data, await clientInfo());
  return { ok: true, message: t.push.saved };
}

/** Forget this browser (notifications turned off on this device). */
export async function removeWebPushAction(endpoint: unknown): Promise<Result> {
  const user = await currentUser();
  if (!user || typeof endpoint !== 'string' || endpoint.length > 1000)
    return { ok: false, message: t.push.failed };
  await removeWebPushSubscription(db(), user.userId, endpoint);
  return { ok: true, message: t.push.removed };
}

/** A test notification to the user's browsers, sent straight away (not through the outbox). */
export async function testWebPushAction(): Promise<Result> {
  const user = await currentUser();
  if (!user) return { ok: false, message: t.push.failed };
  const { env } = await providers();
  if (!webPushEnabled(env)) return { ok: false, message: t.push.notConfigured };
  const tokens = await webPushTokens(db(), user.userId);
  if (!tokens.length) return { ok: false, message: t.push.noDevice };
  const sender = createWebPush({
    publicKey: env.WEB_PUSH_VAPID_PUBLIC_KEY!.trim(),
    privateKey: env.WEB_PUSH_VAPID_PRIVATE_KEY!.trim(),
    subject: env.WEB_PUSH_SUBJECT?.trim() || env.APP_URL,
  });
  const r = await sender.send({
    id: `test-${Date.now()}`,
    channel: 'push',
    to: `user:${user.userId}`,
    pushTokens: tokens,
    subject: t.push.testTitle,
    body: t.push.testBody,
    vars: [],
    data: { link: `${env.APP_URL.replace(/\/$/, '')}/account`, tag: 'gk-test' },
  });
  if (r.invalidTokens?.length)
    for (const tok of r.invalidTokens) {
      const endpoint = (JSON.parse(tok) as { endpoint?: string }).endpoint;
      if (endpoint) await removeWebPushSubscription(db(), user.userId, endpoint);
    }
  if (!r.ok) {
    logger.warn({ error: r.error }, 'test web push failed');
    return { ok: false, message: t.push.failed };
  }
  return { ok: true, message: t.push.testSent };
}
