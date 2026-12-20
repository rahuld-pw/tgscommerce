import { generateVAPIDKeys } from 'web-push';
import { describe, expect, it } from 'vitest';
import {
  appTokensOnly,
  combinePush,
  createNotifier,
  createWebPush,
  isWebPushToken,
  parseSubscription,
  webPushPayload,
  type ChannelSender,
  type OutMessage,
} from '../src';

const sub = (n: number) =>
  JSON.stringify({ endpoint: `https://push.example/${n}`, keys: { p256dh: 'p', auth: 'a' } });

const msg = (pushTokens: string[]): OutMessage => ({
  id: 'n1',
  channel: 'push',
  to: '',
  pushTokens,
  subject: 'Order shipped',
  body: 'GK-1 is on its way',
  vars: [],
  data: { url: 'gurukulam://orders/GK-1', link: 'https://shop.test/orders/GK-1' },
});

const keys = { publicKey: 'pub', privateKey: 'priv', subject: 'mailto:a@b.test' };

function fakeSend(statusFor: (endpoint: string) => number) {
  const calls: { endpoint: string; payload: unknown; opts: unknown }[] = [];
  const send = (async (s: { endpoint: string }, payload: string, opts: unknown) => {
    calls.push({ endpoint: s.endpoint, payload: JSON.parse(payload), opts });
    const status = statusFor(s.endpoint);
    if (status >= 400) throw Object.assign(new Error('push failed'), { statusCode: status });
    return { statusCode: status, body: '', headers: {} };
  }) as never;
  return { send, calls };
}

const recorder = (provider: string, ok = true) => {
  const seen: string[][] = [];
  const s: ChannelSender = {
    channel: 'push',
    provider,
    send: async (m) => {
      seen.push(m.pushTokens ?? []);
      return ok
        ? { ok: true, providerMessageId: provider }
        : { ok: false, permanent: false, error: `${provider} down` };
    },
  };
  return { s, seen };
};

describe('web push', () => {
  it('parses stored subscriptions and rejects anything else', () => {
    expect(parseSubscription(sub(1))).toEqual({
      endpoint: 'https://push.example/1',
      keys: { p256dh: 'p', auth: 'a' },
    });
    expect(parseSubscription('ExponentPushToken[x]')).toBeNull();
    expect(
      parseSubscription('{"endpoint":"http://insecure","keys":{"p256dh":"p","auth":"a"}}'),
    ).toBeNull();
    expect(isWebPushToken(sub(1))).toBe(true);
    expect(isWebPushToken('ExponentPushToken[x]')).toBe(false);
  });

  it('sends the title, body and web link to every browser with VAPID details', async () => {
    const { send, calls } = fakeSend(() => 201);
    const r = await createWebPush({ ...keys, send }).send(msg([sub(1), sub(2)]));
    expect(r).toEqual({ ok: true, providerMessageId: null, invalidTokens: [] });
    expect(calls).toHaveLength(2);
    expect(calls[0]!.payload).toEqual({
      title: 'Order shipped',
      body: 'GK-1 is on its way',
      url: 'https://shop.test/orders/GK-1',
      tag: 'n1',
    });
    expect(calls[0]!.opts).toMatchObject({
      vapidDetails: { subject: 'mailto:a@b.test', publicKey: 'pub', privateKey: 'priv' },
    });
  });

  it('reports gone subscriptions so they are deleted, and succeeds if one browser got it', async () => {
    const { send } = fakeSend((e) => (e.endsWith('/1') ? 410 : 201));
    const r = await createWebPush({ ...keys, send }).send(msg([sub(1), sub(2)]));
    expect(r).toEqual({ ok: true, providerMessageId: null, invalidTokens: [sub(1)] });
  });

  it('retries server errors but not dead subscriptions', async () => {
    const down = await createWebPush({ ...keys, send: fakeSend(() => 503).send }).send(
      msg([sub(1)]),
    );
    expect(down).toMatchObject({ ok: false, permanent: false });
    const gone = await createWebPush({ ...keys, send: fakeSend(() => 404).send }).send(
      msg([sub(1)]),
    );
    expect(gone).toMatchObject({ ok: false, permanent: true, invalidTokens: [sub(1)] });
  });

  it('routes browser subscriptions to web push and the rest to the app sender', async () => {
    const app = recorder('expo');
    const web = recorder('webpush');
    const r = await combinePush(app.s, web.s).send(msg(['ExponentPushToken[a]', sub(1)]));
    expect(r.ok).toBe(true);
    expect(app.seen).toEqual([['ExponentPushToken[a]']]);
    expect(web.seen).toEqual([[sub(1)]]);
    const onlyApp = recorder('expo');
    await appTokensOnly(onlyApp.s).send(msg(['ExponentPushToken[a]', sub(1)]));
    expect(onlyApp.seen).toEqual([['ExponentPushToken[a]']]);
  });

  it('is part of the notifier when VAPID keys are set, even with app push off', () => {
    const k = generateVAPIDKeys();
    const n = createNotifier({
      NOTIFY_PUSH: 'none',
      WEB_PUSH_VAPID_PUBLIC_KEY: k.publicKey,
      WEB_PUSH_VAPID_PRIVATE_KEY: k.privateKey,
    });
    expect(n.sender('push')?.provider).toBe('webpush');
    expect(createNotifier({ NOTIFY_PUSH: 'none' }).sender('push')).toBeUndefined();
    expect(
      createNotifier({
        NOTIFY_PUSH: 'expo',
        WEB_PUSH_VAPID_PUBLIC_KEY: k.publicKey,
        WEB_PUSH_VAPID_PRIVATE_KEY: k.privateKey,
      }).sender('push')?.provider,
    ).toBe('expo+webpush');
    expect(webPushPayload(msg([]))).toContain('"url":"https://shop.test/orders/GK-1"');
  });
});
