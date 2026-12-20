import { sendNotification, type PushSubscription } from 'web-push';
import type { ChannelSender, OutMessage, SendResult } from './types';

export interface WebPushConfig {
  /** VAPID key pair (URL-safe base64), e.g. from `npx web-push generate-vapid-keys`. */
  publicKey: string;
  privateKey: string;
  /** `mailto:` or `https:` contact the push services can reach (VAPID `sub`). */
  subject: string;
  /** Injected in tests; defaults to web-push's sendNotification. */
  send?: typeof sendNotification;
}

/** Browser subscriptions are stored as their JSON in `push_tokens.token` (platform `web`). */
export const isWebPushToken = (token: string) => token.startsWith('{');

export function parseSubscription(token: string): PushSubscription | null {
  try {
    const s = JSON.parse(token) as Partial<PushSubscription>;
    if (
      typeof s.endpoint === 'string' &&
      s.endpoint.startsWith('https://') &&
      typeof s.keys?.p256dh === 'string' &&
      typeof s.keys?.auth === 'string'
    )
      return { endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth } };
  } catch {
    /* not JSON */
  }
  return null;
}

/** The JSON the service worker reads in its `push` handler (see apps/web/public/sw.js). */
export function webPushPayload(m: OutMessage): string {
  return JSON.stringify({
    title: m.subject ?? 'Gurukulam Store',
    body: m.body,
    url: m.data?.link ?? '/',
    tag: m.data?.tag ?? m.id,
  });
}

/**
 * Web Push (VAPID) to the browsers a user turned notifications on in. Gone subscriptions
 * (404/410) come back as invalid tokens so the sender deletes them.
 */
export function createWebPush(cfg: WebPushConfig): ChannelSender {
  const send = cfg.send ?? sendNotification;
  const vapidDetails = {
    subject: cfg.subject,
    publicKey: cfg.publicKey,
    privateKey: cfg.privateKey,
  };
  return {
    channel: 'push',
    provider: 'webpush',
    async send(m: OutMessage): Promise<SendResult> {
      const tokens = (m.pushTokens ?? []).filter(isWebPushToken);
      if (!tokens.length) return { ok: false, permanent: true, error: 'no registered browsers' };
      const payload = webPushPayload(m);
      const invalidTokens: string[] = [];
      let delivered = 0;
      let lastError = '';
      let transient = false;
      for (const token of tokens) {
        const sub = parseSubscription(token);
        if (!sub) {
          invalidTokens.push(token);
          continue;
        }
        try {
          await send(sub, payload, { vapidDetails, TTL: 24 * 3600, urgency: 'high' });
          delivered++;
        } catch (err) {
          const status = (err as { statusCode?: number }).statusCode;
          if (status === 404 || status === 410) invalidTokens.push(token);
          else {
            transient = true;
            lastError = `webpush: ${status ?? ''} ${(err as Error).message}`.trim();
          }
        }
      }
      if (delivered) return { ok: true, providerMessageId: null, invalidTokens };
      return {
        ok: false,
        permanent: !transient,
        error: lastError || 'webpush: no live subscriptions',
        invalidTokens,
      };
    },
  };
}

/**
 * One push sender over several providers: browser subscriptions go to Web Push, the rest
 * (Expo tokens) to the app sender. Succeeds when any provider delivered.
 */
export function combinePush(app: ChannelSender | undefined, web: ChannelSender): ChannelSender {
  if (!app) return web;
  return {
    channel: 'push',
    provider: `${app.provider}+${web.provider}`,
    async send(m: OutMessage): Promise<SendResult> {
      const tokens = m.pushTokens ?? [];
      const webTokens = tokens.filter(isWebPushToken);
      const appTokens = tokens.filter((t) => !isWebPushToken(t));
      const results: SendResult[] = [];
      if (appTokens.length) results.push(await app.send({ ...m, pushTokens: appTokens }));
      if (webTokens.length) results.push(await web.send({ ...m, pushTokens: webTokens }));
      if (!results.length) return { ok: false, permanent: true, error: 'no registered devices' };
      const invalidTokens = results.flatMap((r) => r.invalidTokens ?? []);
      const ok = results.find((r) => r.ok);
      if (ok) return { ok: true, providerMessageId: ok.providerMessageId, invalidTokens };
      const failed = results as Extract<SendResult, { ok: false }>[];
      return {
        ok: false,
        permanent: failed.every((r) => r.permanent),
        error: failed.map((r) => r.error).join('; '),
        invalidTokens,
      };
    },
  };
}

/** The app sender alone: browser subscriptions are left out when Web Push is not configured. */
export function appTokensOnly(app: ChannelSender): ChannelSender {
  return {
    ...app,
    send: (m) => {
      const tokens = (m.pushTokens ?? []).filter((t) => !isWebPushToken(t));
      if (!tokens.length)
        return Promise.resolve({ ok: false, permanent: true, error: 'no registered devices' });
      return app.send({ ...m, pushTokens: tokens });
    },
  };
}
