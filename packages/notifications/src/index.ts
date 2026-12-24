import { createResendEmail, createSmtpEmail } from './email';
import { createFakeSender } from './fake';
import { createMsg91Sms, createMsg91WhatsApp } from './msg91';
import { createExpoPush } from './push';
import { appTokensOnly, combinePush, createWebPush } from './webpush';
import { CHANNELS, type Channel, type ChannelSender, type Notifier } from './types';

export * from './types';
export { render, renderEmailHtml, templateVars, escapeHtml, redact } from './render';
export type { EmailLayout } from './render';
export { createMsg91Sms, createMsg91WhatsApp, type Msg91Config } from './msg91';
export { createResendEmail, createSmtpEmail, type ResendConfig } from './email';
export { createExpoPush, type ExpoPushConfig } from './push';
export { createFakeSender, fakeSent } from './fake';
export {
  createWebPush,
  combinePush,
  appTokensOnly,
  isWebPushToken,
  parseSubscription,
  webPushPayload,
  type WebPushConfig,
} from './webpush';

export interface NotificationsEnv {
  /** fake | msg91 | none (default fake). */
  NOTIFY_SMS?: string;
  /** fake | msg91 | none (default none). */
  NOTIFY_WHATSAPP?: string;
  /** fake | resend | smtp | none (default fake). */
  NOTIFY_EMAIL?: string;
  /** fake | expo | none (default fake). */
  NOTIFY_PUSH?: string;
  MSG91_AUTH_KEY?: string;
  MSG91_WHATSAPP_NUMBER?: string;
  RESEND_API_KEY?: string;
  SMTP_URL?: string;
  EMAIL_FROM?: string;
  EXPO_ACCESS_TOKEN?: string;
  /** Web Push (browsers, PWA): on whenever both VAPID keys are set (D-107). */
  WEB_PUSH_VAPID_PUBLIC_KEY?: string;
  WEB_PUSH_VAPID_PRIVATE_KEY?: string;
  /** VAPID contact: mailto: or https: (default: APP_URL, else mailto:support@example.com). */
  WEB_PUSH_SUBJECT?: string;
  APP_URL?: string;
}

/** Whether browser notifications can be sent (both VAPID keys present). */
export function webPushEnabled(env: NotificationsEnv): boolean {
  return !!(env.WEB_PUSH_VAPID_PUBLIC_KEY?.trim() && env.WEB_PUSH_VAPID_PRIVATE_KEY?.trim());
}

const DEFAULTS: Record<Channel, string> = {
  sms: 'fake',
  whatsapp: 'none',
  email: 'fake',
  push: 'fake',
};
const KEY: Record<Channel, keyof NotificationsEnv> = {
  sms: 'NOTIFY_SMS',
  whatsapp: 'NOTIFY_WHATSAPP',
  email: 'NOTIFY_EMAIL',
  push: 'NOTIFY_PUSH',
};

function need(env: NotificationsEnv, ...keys: (keyof NotificationsEnv)[]) {
  const missing = keys.filter((k) => !env[k]);
  if (missing.length) throw new Error(`${missing.join(', ')} required for notifications`);
}

/** Channel senders for this deployment, from env. A channel set to `none` is skipped. */
export function createNotifier(env: NotificationsEnv): Notifier {
  const senders = new Map<Channel, ChannelSender>();
  for (const ch of CHANNELS) {
    const name = (env[KEY[ch]] ?? DEFAULTS[ch]).trim();
    if (name === 'none' || name === '') continue;
    if (name === 'fake') senders.set(ch, createFakeSender(ch));
    else if (ch === 'sms' && name === 'msg91') {
      need(env, 'MSG91_AUTH_KEY');
      senders.set(ch, createMsg91Sms({ authKey: env.MSG91_AUTH_KEY! }));
    } else if (ch === 'whatsapp' && name === 'msg91') {
      need(env, 'MSG91_AUTH_KEY', 'MSG91_WHATSAPP_NUMBER');
      senders.set(
        ch,
        createMsg91WhatsApp({
          authKey: env.MSG91_AUTH_KEY!,
          whatsappNumber: env.MSG91_WHATSAPP_NUMBER,
        }),
      );
    } else if (ch === 'email' && name === 'resend') {
      need(env, 'RESEND_API_KEY', 'EMAIL_FROM');
      senders.set(ch, createResendEmail({ apiKey: env.RESEND_API_KEY!, from: env.EMAIL_FROM! }));
    } else if (ch === 'email' && name === 'smtp') {
      need(env, 'SMTP_URL', 'EMAIL_FROM');
      senders.set(ch, createSmtpEmail({ url: env.SMTP_URL!, from: env.EMAIL_FROM! }));
    } else if (ch === 'push' && name === 'expo')
      senders.set(ch, createExpoPush({ accessToken: env.EXPO_ACCESS_TOKEN }));
    else throw new Error(`unknown ${KEY[ch]} provider: ${name}`);
  }
  const app = senders.get('push');
  if (webPushEnabled(env)) {
    const web = createWebPush({
      publicKey: env.WEB_PUSH_VAPID_PUBLIC_KEY!.trim(),
      privateKey: env.WEB_PUSH_VAPID_PRIVATE_KEY!.trim(),
      subject: webPushSubject(env),
    });
    // A fake app sender takes every token, browsers included (dev/CI).
    senders.set('push', app?.provider === 'fake' ? app : combinePush(app, web));
  } else if (app && app.provider !== 'fake') senders.set('push', appTokensOnly(app));
  return { sender: (c) => senders.get(c), enabled: [...senders.keys()] };
}

function webPushSubject(env: NotificationsEnv): string {
  const s = env.WEB_PUSH_SUBJECT?.trim();
  if (s && /^(mailto:|https:)/.test(s)) return s;
  if (env.APP_URL?.startsWith('https://')) return env.APP_URL;
  return 'mailto:support@example.com';
}

/**
 * Channels backed by a real provider account (MSG91, SMTP/Resend, Expo, Web Push), not the
 * fake or `none` defaults. Optional nudges (cart reminders, D-157) only go out on these.
 */
export function linkedChannels(notifier: Notifier): Channel[] {
  return notifier.enabled.filter((c) => {
    const s = notifier.sender(c);
    return !!s && s.provider !== 'fake';
  });
}
