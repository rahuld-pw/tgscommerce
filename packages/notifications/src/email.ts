import { defaultHttp, postJson, type Http } from './http';
import type { ChannelSender, OutMessage, SendResult } from './types';

export interface ResendConfig {
  apiKey: string;
  from: string;
  baseUrl?: string;
  http?: Http;
}

/** Resend (https://resend.com) transactional email; the outbox id is the idempotency key. */
export function createResendEmail(cfg: ResendConfig): ChannelSender {
  const base = cfg.baseUrl ?? 'https://api.resend.com';
  const http = cfg.http ?? defaultHttp();
  return {
    channel: 'email',
    provider: 'resend',
    async send(m: OutMessage): Promise<SendResult> {
      const r = await postJson(
        http,
        `${base}/emails`,
        {
          from: cfg.from,
          to: [m.to],
          subject: m.subject ?? '',
          text: m.body,
          html: m.html ?? undefined,
        },
        { authorization: `Bearer ${cfg.apiKey}`, 'idempotency-key': `gk-${m.id}` },
      );
      if (!r.ok) return r;
      return { ok: true, providerMessageId: (r.json as { id?: string } | null)?.id ?? null };
    },
  };
}

interface Transport {
  sendMail(opts: {
    from: string;
    to: string;
    subject: string;
    text: string;
    html?: string;
    messageId?: string;
  }): Promise<{ messageId?: string; rejected?: unknown[] }>;
}

/**
 * Plain SMTP (any provider, or a local relay on the VPS). `url` is an smtp(s):// URL with
 * credentials, e.g. smtps://user:pass@smtp.example.com:465.
 */
export function createSmtpEmail(cfg: {
  url: string;
  from: string;
  domain?: string;
}): ChannelSender {
  let transport: Promise<Transport> | null = null;
  const get = () =>
    (transport ??= import('nodemailer').then((nm) =>
      (nm as unknown as { createTransport(u: string): Transport }).createTransport(cfg.url),
    ));
  return {
    channel: 'email',
    provider: 'smtp',
    async send(m: OutMessage): Promise<SendResult> {
      try {
        const t = await get();
        const info = await t.sendMail({
          from: cfg.from,
          to: m.to,
          subject: m.subject ?? '',
          text: m.body,
          html: m.html ?? undefined,
          messageId: `<${m.id}@${cfg.domain ?? 'gurukulam.local'}>`,
        });
        if (info.rejected?.length)
          return { ok: false, permanent: true, error: 'recipient rejected by the SMTP server' };
        return { ok: true, providerMessageId: info.messageId ?? null };
      } catch (e) {
        const code = (e as { responseCode?: number }).responseCode;
        return {
          ok: false,
          permanent: typeof code === 'number' && code >= 500 && code < 600,
          error: `smtp: ${(e as Error).message}`,
        };
      }
    },
  };
}
