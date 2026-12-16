import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { createdAt, id, timestamps, tstz } from './_helpers';
import { actorType, notificationChannel, notificationStatus } from './enums';
import { profiles } from './identity';

/** Inbound webhooks. Unique (source, event_id) makes processing idempotent. */
export const webhookEvents = pgTable(
  'webhook_events',
  {
    id: id(),
    source: text('source').notNull(),
    eventId: text('event_id').notNull(),
    signatureValid: boolean('signature_valid').notNull(),
    payload: jsonb('payload').notNull(),
    receivedAt: tstz('received_at').notNull().defaultNow(),
    processedAt: tstz('processed_at'),
    error: text('error'),
  },
  (t) => [
    uniqueIndex('webhook_events_source_event_unique').on(t.source, t.eventId),
    index('webhook_events_received_idx').on(t.receivedAt),
  ],
);

export const notificationTemplates = pgTable(
  'notification_templates',
  {
    id: id(),
    key: text('key').notNull(),
    channel: notificationChannel('channel').notNull(),
    locale: text('locale').notNull().default('en'),
    subject: text('subject'),
    body: text('body').notNull(),
    providerTemplateId: text('provider_template_id'),
    /** Promotional message: needs marketing consent (D-092). */
    marketing: boolean('marketing').notNull().default(false),
    active: boolean('active').notNull().default(true),
    ...timestamps(),
  },
  (t) => [uniqueIndex('notification_templates_unique').on(t.key, t.channel, t.locale)],
);

/** Outbox; a job delivers queued rows. */
export const notifications = pgTable(
  'notifications',
  {
    id: id(),
    userId: uuid('user_id').references(() => profiles.id, { onDelete: 'set null' }),
    channel: notificationChannel('channel').notNull(),
    templateKey: text('template_key').notNull(),
    payload: jsonb('payload').notNull(),
    toAddress: text('to_address').notNull(),
    status: notificationStatus('status').notNull().default('queued'),
    attempts: integer('attempts').notNull().default(0),
    providerMessageId: text('provider_message_id'),
    error: text('error'),
    sentAt: tstz('sent_at'),
    /** When the sender may next try this row (backoff, D-093). */
    nextAttemptAt: tstz('next_attempt_at').notNull().defaultNow(),
    /** Set while a sender works on the row; stale claims are retaken. */
    claimedAt: tstz('claimed_at'),
    ...timestamps(),
  },
  (t) => [
    index('notifications_status_idx').on(t.status, t.createdAt),
    index('notifications_due_idx').on(t.status, t.nextAttemptAt),
    index('notifications_user_idx').on(t.userId),
  ],
);

/** Append-only audit trail for stock, price, status and permission changes. */
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    actorType: actorType('actor_type').notNull(),
    actorId: uuid('actor_id'),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id'),
    before: jsonb('before'),
    after: jsonb('after'),
    ip: text('ip'),
    userAgent: text('user_agent'),
    createdAt: createdAt(),
  },
  (t) => [
    index('audit_logs_entity_idx').on(t.entityType, t.entityId),
    index('audit_logs_actor_idx').on(t.actorId, t.createdAt),
    index('audit_logs_created_idx').on(t.createdAt),
  ],
);

/** Fixed-window rate limit counters (DB-backed, works without Redis). */
export const rateLimits = pgTable('rate_limits', {
  key: text('key').primaryKey(),
  windowStart: tstz('window_start').notNull(),
  count: integer('count').notNull().default(0),
});

/** Fake auth provider's OTP store (dev/test only; Supabase handles this in production). */
export const devOtps = pgTable('dev_otps', {
  phone: text('phone').primaryKey(),
  codeHash: text('code_hash').notNull(),
  expiresAt: tstz('expires_at').notNull(),
  attempts: integer('attempts').notNull().default(0),
  createdAt: createdAt(),
});

/** Fake auth provider's credential store for staff email/password (dev/test only). */
export const devCredentials = pgTable('dev_credentials', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => profiles.id, { onDelete: 'cascade' }),
  passwordHash: text('password_hash').notNull(),
  ...timestamps(),
});

/**
 * App sessions. The app issues its own signed token (web cookie / mobile bearer) whose `sid`
 * must exist here and not be revoked, so logout and blocking take effect immediately and the
 * auth provider can be swapped (DECISIONS D-017).
 */
export const authSessions = pgTable(
  'auth_sessions',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    client: text('client').notNull().default('web'),
    userAgent: text('user_agent'),
    ip: text('ip'),
    expiresAt: tstz('expires_at').notNull(),
    revokedAt: tstz('revoked_at'),
    lastSeenAt: tstz('last_seen_at').notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (t) => [index('auth_sessions_user_idx').on(t.userId)],
);

/**
 * One-time codes that let the mobile app open a web page (checkout payment) signed in as the
 * same session, without putting the session token in a URL (DECISIONS D-085). Server-only.
 */
export const authHandoffs = pgTable('auth_handoffs', {
  id: id(),
  codeHash: text('code_hash').notNull().unique(),
  sessionId: uuid('session_id')
    .notNull()
    .references(() => authSessions.id, { onDelete: 'cascade' }),
  nextPath: text('next_path').notNull(),
  expiresAt: tstz('expires_at').notNull(),
  usedAt: tstz('used_at'),
  createdAt: createdAt(),
});

/**
 * One-time login codes of the app auth provider (and the fake provider's email codes).
 * `identifier` is `email:<address>` or `phone:<E.164>`; the code is HMAC-hashed with the pepper.
 */
export const loginOtps = pgTable('login_otps', {
  identifier: text('identifier').primaryKey(),
  codeHash: text('code_hash').notNull(),
  expiresAt: tstz('expires_at').notNull(),
  attempts: integer('attempts').notNull().default(0),
  createdAt: createdAt(),
});

/** Staff passwords of the app auth provider (scrypt hashes). */
export const userCredentials = pgTable('user_credentials', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => profiles.id, { onDelete: 'cascade' }),
  passwordHash: text('password_hash').notNull(),
  ...timestamps(),
});

/**
 * Provider keys entered in admin (Integrations). `secretBox` is AES-256-GCM encrypted JSON of the
 * integration's fields; it is decrypted only on the server to build providers (D-104).
 */
export const integrationSettings = pgTable('integration_settings', {
  id: text('id').primaryKey(),
  enabled: boolean('enabled').notNull().default(false),
  secretBox: text('secret_box').notNull(),
  updatedBy: uuid('updated_by').references(() => profiles.id, { onDelete: 'set null' }),
  ...timestamps(),
});
