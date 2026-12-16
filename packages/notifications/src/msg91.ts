import { defaultHttp, postJson, type Http } from './http';
import type { ChannelSender, OutMessage, SendResult } from './types';

export interface Msg91Config {
  authKey: string;
  /** WhatsApp business number registered with MSG91 (digits, with country code). */
  whatsappNumber?: string;
  baseUrl?: string;
  http?: Http;
}

const mobile = (to: string) => to.replace(/\D/g, '').replace(/^0+/, '');

/**
 * MSG91 SMS through the Flow API. India requires DLT: the flow (template_id) wraps the
 * DLT-registered template, and its ##variables## are filled from the message vars by name.
 * Written from MSG91's public docs; not yet run against a live account (DECISIONS D-091).
 */
export function createMsg91Sms(cfg: Msg91Config): ChannelSender {
  const base = cfg.baseUrl ?? 'https://control.msg91.com';
  const http = cfg.http ?? defaultHttp();
  return {
    channel: 'sms',
    provider: 'msg91',
    async send(m: OutMessage): Promise<SendResult> {
      if (!m.templateId)
        return { ok: false, permanent: true, error: 'no DLT/flow template id for this SMS' };
      const r = await postJson(
        http,
        `${base}/api/v5/flow`,
        {
          template_id: m.templateId,
          short_url: '0',
          recipients: [{ mobiles: mobile(m.to), ...Object.fromEntries(m.vars) }],
        },
        { authkey: cfg.authKey },
      );
      if (!r.ok) return r;
      const j = r.json as { type?: string; message?: string } | null;
      if (j?.type !== 'success')
        return { ok: false, permanent: true, error: `msg91: ${j?.message ?? 'rejected'}` };
      return { ok: true, providerMessageId: j.message ?? null };
    },
  };
}

/**
 * MSG91 WhatsApp template message. The template name must be approved by Meta; its body
 * parameters are filled in template order (body_1, body_2, …).
 */
export function createMsg91WhatsApp(cfg: Msg91Config): ChannelSender {
  const base = cfg.baseUrl ?? 'https://control.msg91.com';
  const http = cfg.http ?? defaultHttp();
  return {
    channel: 'whatsapp',
    provider: 'msg91',
    async send(m: OutMessage): Promise<SendResult> {
      if (!cfg.whatsappNumber)
        return { ok: false, permanent: true, error: 'MSG91_WHATSAPP_NUMBER is not set' };
      if (!m.templateId)
        return { ok: false, permanent: true, error: 'no approved WhatsApp template name' };
      const components: Record<string, { type: 'text'; value: string }> = {};
      m.vars.forEach(([, v], i) => (components[`body_${i + 1}`] = { type: 'text', value: v }));
      const r = await postJson(
        http,
        `${base}/api/v5/whatsapp/whatsapp-outbound-message/bulk/`,
        {
          integrated_number: cfg.whatsappNumber,
          content_type: 'template',
          payload: {
            messaging_product: 'whatsapp',
            type: 'template',
            template: {
              name: m.templateId,
              language: { code: m.locale ?? 'en', policy: 'deterministic' },
              to_and_components: [{ to: [mobile(m.to)], components }],
            },
          },
        },
        { authkey: cfg.authKey },
      );
      if (!r.ok) return r;
      const j = r.json as { status?: string; request_id?: string; errors?: unknown } | null;
      if (j?.status !== 'success')
        return { ok: false, permanent: true, error: `msg91: ${JSON.stringify(j).slice(0, 200)}` };
      return { ok: true, providerMessageId: j.request_id ?? null };
    },
  };
}
