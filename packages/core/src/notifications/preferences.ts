import { type Database, schema, sql, withUserContext, writeAudit } from '@gk/db';
import { notFound } from '../errors';

export interface NotificationPreferences {
  /** Order updates by SMS are always on (transactional, D-092). */
  sms: true;
  whatsapp: boolean;
  email: boolean;
  push: boolean;
  marketing: boolean;
  /** Whether an email address is on file (email updates need one). */
  hasEmail: boolean;
}

export async function getPreferences(
  db: Database,
  userId: string,
): Promise<NotificationPreferences> {
  return withUserContext(db, { userId }, async (tx) => {
    const [p] = await tx
      .select({
        whatsapp: schema.profiles.whatsappConsent,
        email: schema.profiles.emailUpdates,
        push: schema.profiles.pushUpdates,
        marketing: schema.profiles.marketingSmsConsent,
        address: schema.profiles.email,
      })
      .from(schema.profiles)
      .where(sql`${schema.profiles.id} = ${userId}`);
    if (!p) throw notFound('profile');
    return {
      sms: true,
      whatsapp: p.whatsapp,
      email: p.email,
      push: p.push,
      marketing: p.marketing,
      hasEmail: !!p.address,
    };
  });
}

export type PreferencesPatch = Partial<
  Pick<NotificationPreferences, 'whatsapp' | 'email' | 'push' | 'marketing'>
>;

/**
 * The customer's own choices. Consent changes are timestamped and audited (SPEC §9.3). Runs on
 * the owner connection, scoped to `userId` explicitly, because customers cannot write
 * `audit_logs` under RLS.
 */
export async function updatePreferences(
  db: Database,
  userId: string,
  patch: PreferencesPatch,
  meta: { ip?: string | null; userAgent?: string | null } = {},
): Promise<NotificationPreferences> {
  await db.transaction(async (tx) => {
    const [before] = await tx
      .select({
        whatsapp: schema.profiles.whatsappConsent,
        email: schema.profiles.emailUpdates,
        push: schema.profiles.pushUpdates,
        marketing: schema.profiles.marketingSmsConsent,
      })
      .from(schema.profiles)
      .where(sql`${schema.profiles.id} = ${userId}`);
    if (!before) throw notFound('profile');
    const after = {
      ...before,
      ...Object.fromEntries(Object.entries(patch).filter(([, v]) => typeof v === 'boolean')),
    };
    if (JSON.stringify(after) === JSON.stringify(before)) return;
    const consentChanged =
      after.whatsapp !== before.whatsapp || after.marketing !== before.marketing;
    await tx
      .update(schema.profiles)
      .set({
        whatsappConsent: after.whatsapp,
        emailUpdates: after.email,
        pushUpdates: after.push,
        marketingSmsConsent: after.marketing,
        ...(consentChanged ? { consentUpdatedAt: sql`now()` } : {}),
        updatedAt: sql`now()`,
      })
      .where(sql`${schema.profiles.id} = ${userId}`);
    await writeAudit(tx, {
      actorType: 'user',
      actorId: userId,
      action: 'profile.notification_preferences',
      entityType: 'profile',
      entityId: userId,
      before,
      after,
      ip: meta.ip ?? null,
      userAgent: meta.userAgent ?? null,
    });
  });
  return getPreferences(db, userId);
}
