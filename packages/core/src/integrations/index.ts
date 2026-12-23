import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto';
import { type Database, eq, schema, sql, writeAudit } from '@gk/db';
import type { AdminContext } from '../admin/tx';
import { assertCan } from '../authz';
import { invalid, notFound } from '../errors';

/**
 * Provider keys entered in admin (D-104). Each integration is a set of fields named like the env
 * variables they stand for; enabled integrations are laid over the process env when providers are
 * built, so the same code paths serve env-configured (VPS) and admin-configured deployments.
 * Values are AES-256-GCM encrypted at rest; secrets never leave the server or reach the audit log.
 */
export interface IntegrationField {
  key: string;
  secret: boolean;
  required: boolean;
  kind?: 'text' | 'email' | 'number';
  /** Pre-filled for a new integration (e.g. smtp.gmail.com). */
  placeholder?: string;
}

export interface IntegrationDef {
  id: IntegrationId;
  group: 'messages' | 'payments' | 'couriers' | 'location';
  fields: IntegrationField[];
  /** Env variables this integration supplies when enabled. */
  toEnv(values: Record<string, string>): Record<string, string>;
  /** Format checks on save; returns the bad field keys (D-152). */
  check?(values: Record<string, string>): string[];
}

export type IntegrationId =
  'smtp' | 'msg91' | 'expo' | 'webpush' | 'razorpay' | 'shiprocket' | 'delhivery' | 'googlemaps';

const f = (key: string, opts: Partial<Omit<IntegrationField, 'key'>> = {}): IntegrationField => ({
  key,
  secret: false,
  required: true,
  ...opts,
});

const smtpUrl = (v: Record<string, string>) => {
  const host = v.SMTP_HOST || 'smtp.gmail.com';
  const port = v.SMTP_PORT || '465';
  // Gmail shows app passwords in groups of four; the spaces are not part of the password.
  const pass = /gmail\.com$/i.test(host) ? v.SMTP_PASSWORD!.replace(/\s+/g, '') : v.SMTP_PASSWORD!;
  const scheme = port === '465' ? 'smtps' : 'smtp';
  return `${scheme}://${encodeURIComponent(v.SMTP_USER!)}:${encodeURIComponent(pass)}@${host}:${port}`;
};

export const INTEGRATIONS: readonly IntegrationDef[] = [
  {
    id: 'smtp',
    group: 'messages',
    fields: [
      f('SMTP_HOST', { placeholder: 'smtp.gmail.com' }),
      f('SMTP_PORT', { kind: 'number', placeholder: '465' }),
      f('SMTP_USER', { kind: 'email' }),
      f('SMTP_PASSWORD', { secret: true }),
      f('EMAIL_FROM', { required: false, placeholder: 'Gurukulam Store <you@gmail.com>' }),
    ],
    toEnv: (v) => ({
      NOTIFY_EMAIL: 'smtp',
      SMTP_URL: smtpUrl(v),
      EMAIL_FROM: v.EMAIL_FROM || `Gurukulam Store <${v.SMTP_USER}>`,
    }),
  },
  {
    id: 'msg91',
    group: 'messages',
    fields: [
      f('MSG91_AUTH_KEY', { secret: true }),
      f('MSG91_OTP_TEMPLATE_ID', { required: false }),
      f('MSG91_WHATSAPP_NUMBER', { required: false }),
    ],
    toEnv: (v) => ({
      NOTIFY_SMS: 'msg91',
      MSG91_AUTH_KEY: v.MSG91_AUTH_KEY!,
      ...(v.MSG91_OTP_TEMPLATE_ID ? { MSG91_OTP_TEMPLATE_ID: v.MSG91_OTP_TEMPLATE_ID } : {}),
      ...(v.MSG91_WHATSAPP_NUMBER
        ? { NOTIFY_WHATSAPP: 'msg91', MSG91_WHATSAPP_NUMBER: v.MSG91_WHATSAPP_NUMBER }
        : {}),
    }),
  },
  {
    id: 'expo',
    group: 'messages',
    fields: [f('EXPO_ACCESS_TOKEN', { secret: true, required: false })],
    toEnv: (v) => ({
      NOTIFY_PUSH: 'expo',
      ...(v.EXPO_ACCESS_TOKEN ? { EXPO_ACCESS_TOKEN: v.EXPO_ACCESS_TOKEN } : {}),
    }),
  },
  {
    id: 'webpush',
    group: 'messages',
    fields: [
      f('WEB_PUSH_VAPID_PUBLIC_KEY'),
      f('WEB_PUSH_VAPID_PRIVATE_KEY', { secret: true }),
      f('WEB_PUSH_SUBJECT', { required: false, placeholder: 'mailto:you@gmail.com' }),
    ],
    toEnv: (v) => ({
      WEB_PUSH_VAPID_PUBLIC_KEY: v.WEB_PUSH_VAPID_PUBLIC_KEY!,
      WEB_PUSH_VAPID_PRIVATE_KEY: v.WEB_PUSH_VAPID_PRIVATE_KEY!,
      ...(v.WEB_PUSH_SUBJECT ? { WEB_PUSH_SUBJECT: v.WEB_PUSH_SUBJECT } : {}),
    }),
  },
  {
    id: 'razorpay',
    group: 'payments',
    fields: [
      f('RAZORPAY_KEY_ID'),
      f('RAZORPAY_KEY_SECRET', { secret: true }),
      f('RAZORPAY_WEBHOOK_SECRET', { secret: true }),
    ],
    toEnv: (v) => ({
      PAYMENTS_PROVIDER: 'razorpay',
      RAZORPAY_KEY_ID: v.RAZORPAY_KEY_ID!,
      RAZORPAY_KEY_SECRET: v.RAZORPAY_KEY_SECRET!,
      RAZORPAY_WEBHOOK_SECRET: v.RAZORPAY_WEBHOOK_SECRET!,
    }),
    // Pasting the secret into the key id box is the usual mistake.
    check: (v) => [
      ...(v.RAZORPAY_KEY_ID && !/^rzp_(test|live)_[A-Za-z0-9]+$/.test(v.RAZORPAY_KEY_ID)
        ? ['RAZORPAY_KEY_ID']
        : []),
      ...(v.RAZORPAY_KEY_SECRET && /^rzp_/.test(v.RAZORPAY_KEY_SECRET)
        ? ['RAZORPAY_KEY_SECRET']
        : []),
    ],
  },
  {
    id: 'shiprocket',
    group: 'couriers',
    fields: [
      f('SHIPROCKET_EMAIL', { kind: 'email' }),
      f('SHIPROCKET_PASSWORD', { secret: true }),
      f('SHIPROCKET_WEBHOOK_TOKEN', { secret: true }),
    ],
    toEnv: (v) => ({
      SHIPROCKET_EMAIL: v.SHIPROCKET_EMAIL!,
      SHIPROCKET_PASSWORD: v.SHIPROCKET_PASSWORD!,
      SHIPROCKET_WEBHOOK_TOKEN: v.SHIPROCKET_WEBHOOK_TOKEN!,
    }),
  },
  {
    id: 'delhivery',
    group: 'couriers',
    fields: [
      f('DELHIVERY_API_TOKEN', { secret: true }),
      f('DELHIVERY_WEBHOOK_TOKEN', { secret: true }),
    ],
    toEnv: (v) => ({
      DELHIVERY_API_TOKEN: v.DELHIVERY_API_TOKEN!,
      DELHIVERY_WEBHOOK_TOKEN: v.DELHIVERY_WEBHOOK_TOKEN!,
    }),
  },
  {
    id: 'googlemaps',
    group: 'location',
    fields: [f('GOOGLE_MAPS_API_KEY', { secret: true })],
    toEnv: (v) => ({ GEO_PROVIDER: 'google', GOOGLE_MAPS_API_KEY: v.GOOGLE_MAPS_API_KEY! }),
  },
];

const COURIERS: IntegrationId[] = ['shiprocket', 'delhivery'];
const defOf = (id: string) => INTEGRATIONS.find((d) => d.id === id);

// ---------- encryption ----------

export interface SettingsKeySource {
  CODE_PEPPER: string;
  SETTINGS_ENCRYPTION_KEY?: string;
}

const keyOf = (src: SettingsKeySource) =>
  src.SETTINGS_ENCRYPTION_KEY
    ? createHash('sha256').update(src.SETTINGS_ENCRYPTION_KEY).digest()
    : createHmac('sha256', src.CODE_PEPPER).update('integration-settings:v1').digest();

/** The row id is bound in as associated data, so a box cannot be moved to another integration. */
export function sealSettings(src: SettingsKeySource, id: string, values: Record<string, string>) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', keyOf(src), iv);
  c.setAAD(Buffer.from(id));
  const body = Buffer.concat([c.update(JSON.stringify(values), 'utf8'), c.final()]);
  return `v1.${iv.toString('base64url')}.${body.toString('base64url')}.${c.getAuthTag().toString('base64url')}`;
}

export function openSettings(
  src: SettingsKeySource,
  id: string,
  box: string,
): Record<string, string> | null {
  const [v, iv, body, tag] = box.split('.');
  if (v !== 'v1' || !iv || !body || !tag) return null;
  try {
    const d = createDecipheriv('aes-256-gcm', keyOf(src), Buffer.from(iv, 'base64url'));
    d.setAAD(Buffer.from(id));
    d.setAuthTag(Buffer.from(tag, 'base64url'));
    const json = Buffer.concat([d.update(Buffer.from(body, 'base64url')), d.final()]).toString();
    return JSON.parse(json) as Record<string, string>;
  } catch {
    return null;
  }
}

// ---------- overlay ----------

type BaseEnv = SettingsKeySource & Record<string, string | undefined>;
interface Loaded {
  at: number;
  version: string;
  rows: { id: string; enabled: boolean; updatedAt: Date; values: Record<string, string> }[];
}
const CACHE_MS = 30_000;
let cache: Loaded | null = null;

/** Drop the cached settings (after a save); other instances pick changes up within 30 s. */
export function integrationsChanged() {
  cache = null;
}

async function load(db: Database, src: SettingsKeySource): Promise<Loaded> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache;
  const rows = await db.select().from(schema.integrationSettings);
  const loaded: Loaded = {
    at: Date.now(),
    version: rows
      .map((r) => `${r.id}:${r.enabled ? 1 : 0}:${r.updatedAt.getTime()}`)
      .sort()
      .join('|'),
    rows: rows.map((r) => ({
      id: r.id,
      enabled: r.enabled,
      updatedAt: r.updatedAt,
      values: openSettings(src, r.id, r.secretBox) ?? {},
    })),
  };
  cache = loaded;
  return loaded;
}

/**
 * The env to build providers from: the process env with every enabled admin integration laid
 * over it. `version` changes whenever the saved settings change, so callers can rebuild.
 */
export async function integrationEnv(
  db: Database,
  base: BaseEnv,
): Promise<{ env: Record<string, string | undefined>; version: string }> {
  const { rows, version } = await load(db, base);
  const env: Record<string, string | undefined> = { ...base };
  const couriers: string[] = [];
  for (const def of INTEGRATIONS) {
    const row = rows.find((r) => r.id === def.id && r.enabled);
    if (!row || missingRequired(def, row.values).length) continue;
    Object.assign(env, def.toEnv(row.values));
    if (COURIERS.includes(def.id)) couriers.push(def.id);
  }
  if (couriers.length) {
    const rest = (base.SHIPPING_PROVIDERS ?? '')
      .split(',')
      .map((x) => x.trim())
      .filter((x) => x && x !== 'fake' && !couriers.includes(x));
    env.SHIPPING_PROVIDERS = [...couriers, ...rest].join(',');
  }
  return { env, version };
}

function missingRequired(def: IntegrationDef, values: Record<string, string>) {
  return def.fields.filter((x) => x.required && !values[x.key]?.trim()).map((x) => x.key);
}

// ---------- admin ----------

export interface IntegrationView {
  id: IntegrationId;
  group: IntegrationDef['group'];
  enabled: boolean;
  updatedAt: Date | null;
  fields: {
    key: string;
    secret: boolean;
    required: boolean;
    kind: 'text' | 'email' | 'number';
    placeholder: string | null;
    /** Non-secret values are shown; secrets only say whether one is saved. */
    value: string | null;
    saved: boolean;
    /** Also set in the server environment (the saved value wins while enabled). */
    inEnv: boolean;
  }[];
}

export async function listIntegrations(
  ctx: AdminContext,
  base: BaseEnv,
): Promise<IntegrationView[]> {
  assertCan(ctx.actor, 'integrations.manage');
  integrationsChanged();
  const { rows } = await load(ctx.db, base);
  return INTEGRATIONS.map((def) => {
    const row = rows.find((r) => r.id === def.id);
    const values = row?.values ?? {};
    return {
      id: def.id,
      group: def.group,
      enabled: !!row?.enabled,
      updatedAt: row?.updatedAt ?? null,
      fields: def.fields.map((x) => ({
        key: x.key,
        secret: x.secret,
        required: x.required,
        kind: x.kind ?? 'text',
        placeholder: x.placeholder ?? null,
        value: x.secret ? null : (values[x.key] ?? null),
        saved: !!values[x.key],
        inEnv: !!base[x.key],
      })),
    };
  });
}

/**
 * Save an integration. A blank secret keeps the saved one; a blank plain field clears it.
 * Enabling requires every required field. The audit row lists changed field names only.
 */
export async function saveIntegration(
  ctx: AdminContext,
  base: SettingsKeySource,
  id: string,
  input: { enabled: boolean; values: Record<string, string | undefined> },
): Promise<void> {
  assertCan(ctx.actor, 'integrations.manage');
  const def = defOf(id);
  if (!def) throw notFound('integration');
  const [existing] = await ctx.db
    .select()
    .from(schema.integrationSettings)
    .where(eq(schema.integrationSettings.id, id));
  const before = existing ? (openSettings(base, id, existing.secretBox) ?? {}) : {};
  const next: Record<string, string> = {};
  const changed: string[] = [];
  for (const field of def.fields) {
    const raw = input.values[field.key]?.trim() ?? '';
    const value = raw === '' && field.secret ? (before[field.key] ?? '') : raw;
    if (value) next[field.key] = value;
    if ((before[field.key] ?? '') !== value) changed.push(field.key);
  }
  if (input.enabled) {
    const missing = missingRequired(def, next);
    if (missing.length) throw invalid(`missing ${missing.join(', ')}`, { missing });
  }
  const bad = def.check?.(next) ?? [];
  if (bad.length) throw invalid(`check ${bad.join(', ')}`, { bad });
  await ctx.db.transaction(async (tx) => {
    await tx
      .insert(schema.integrationSettings)
      .values({
        id,
        enabled: input.enabled,
        secretBox: sealSettings(base, id, next),
        updatedBy: ctx.actor.userId,
      })
      .onConflictDoUpdate({
        target: schema.integrationSettings.id,
        set: {
          enabled: input.enabled,
          secretBox: sealSettings(base, id, next),
          updatedBy: ctx.actor.userId,
          updatedAt: sql`now()`,
        },
      });
    await writeAudit(tx, {
      actorType: 'user',
      actorId: ctx.actor.userId,
      action: 'integration.updated',
      entityType: 'integration',
      entityId: id,
      before: existing ? { enabled: existing.enabled } : null,
      after: { enabled: input.enabled, changedFields: changed },
      ip: ctx.ip ?? null,
      userAgent: ctx.userAgent ?? null,
    });
  });
  integrationsChanged();
}
