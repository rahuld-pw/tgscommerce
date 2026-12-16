export type Channel = 'sms' | 'whatsapp' | 'email' | 'push';
export const CHANNELS: readonly Channel[] = ['sms', 'whatsapp', 'email', 'push'];

/** One rendered message, ready for a provider. Built by the outbox sender from a template. */
export interface OutMessage {
  /** Outbox row id: providers that support it get it as an idempotency key. */
  id: string;
  channel: Channel;
  /** E.164 phone (+91…) for sms/whatsapp, an email address for email; unused for push. */
  to: string;
  /** Expo push tokens of the user's devices (push only). */
  pushTokens?: string[];
  subject?: string | null;
  /** Rendered plain text (SMS text, email text part, push body). */
  body: string;
  /** Rendered HTML (email only). */
  html?: string | null;
  /** DLT / MSG91 flow id (sms) or approved template name (whatsapp). */
  templateId?: string | null;
  /** Template variables, in template order (MSG91 flows and WhatsApp templates fill these). */
  vars: [string, string][];
  /** Push payload, e.g. { url: 'gurukulam://orders/GK-…' }. */
  data?: Record<string, string>;
  locale?: string;
}

export type SendResult =
  | { ok: true; providerMessageId: string | null; invalidTokens?: string[] }
  | {
      ok: false;
      /** Permanent failures (bad number, rejected template) are not retried. */
      permanent: boolean;
      error: string;
      invalidTokens?: string[];
    };

export interface ChannelSender {
  channel: Channel;
  /** Provider name for logs and the admin outbox (msg91, resend, smtp, expo, fake). */
  provider: string;
  send(m: OutMessage): Promise<SendResult>;
}

export interface Notifier {
  /** The sender for a channel, or undefined when the channel is switched off. */
  sender(channel: Channel): ChannelSender | undefined;
  enabled: Channel[];
}
