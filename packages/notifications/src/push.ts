import { defaultHttp, postJson, type Http } from './http';
import type { ChannelSender, OutMessage, SendResult } from './types';

export interface ExpoPushConfig {
  /** Optional: needed only when "enhanced push security" is on for the Expo project. */
  accessToken?: string;
  baseUrl?: string;
  http?: Http;
}

type Ticket =
  { status: 'ok'; id: string } | { status: 'error'; message: string; details?: { error?: string } };

/** Expo push service: one message per device token; dead tokens are reported back. */
export function createExpoPush(cfg: ExpoPushConfig = {}): ChannelSender {
  const base = cfg.baseUrl ?? 'https://exp.host';
  const http = cfg.http ?? defaultHttp();
  return {
    channel: 'push',
    provider: 'expo',
    async send(m: OutMessage): Promise<SendResult> {
      const tokens = m.pushTokens ?? [];
      if (!tokens.length) return { ok: false, permanent: true, error: 'no registered devices' };
      const r = await postJson(
        http,
        `${base}/--/api/v2/push/send`,
        tokens.map((to) => ({
          to,
          title: m.subject ?? undefined,
          body: m.body,
          data: m.data ?? {},
          sound: 'default',
          channelId: 'orders',
        })),
        cfg.accessToken ? { authorization: `Bearer ${cfg.accessToken}` } : {},
      );
      if (!r.ok) return r;
      const tickets = ((r.json as { data?: Ticket[] } | null)?.data ?? []) as Ticket[];
      const invalidTokens = tickets
        .map((t, i) =>
          t.status === 'error' && t.details?.error === 'DeviceNotRegistered' ? tokens[i]! : null,
        )
        .filter((x): x is string => !!x);
      const ok = tickets.find((t): t is Extract<Ticket, { status: 'ok' }> => t.status === 'ok');
      if (ok) return { ok: true, providerMessageId: ok.id, invalidTokens };
      const err = tickets.find((t) => t.status === 'error') as
        Extract<Ticket, { status: 'error' }> | undefined;
      return {
        ok: false,
        permanent: invalidTokens.length === tokens.length,
        error: `expo: ${err?.message ?? 'no tickets'}`,
        invalidTokens,
      };
    },
  };
}
