import { type Database, schema, sql, withServiceTx, writeAudit } from '@gk/db';
import {
  POLICY_KEYS,
  type SiteContent,
  type SiteContentInput,
  siteContentSchema,
} from '@gk/validators';
import type { AdminContext } from '../admin/tx';
import { assertCan } from '../authz';
import { invalid } from '../errors';
import { istParts } from '../time';

export const SITE_CONTENT_KEY = 'site_content';

/** Stored site content, or the empty defaults when nothing (or something unreadable) is saved. */
export async function getSiteContent(db: Database): Promise<SiteContent> {
  const [row] = await db
    .select({ value: schema.settings.value })
    .from(schema.settings)
    .where(sql`${schema.settings.key} = ${SITE_CONTENT_KEY}`);
  const parsed = siteContentSchema.safeParse(row?.value ?? {});
  return parsed.success ? parsed.data : siteContentSchema.parse({});
}

/**
 * Save footer, contact, business and policy content. Central admins may edit it although
 * `settings` rows are super-admin writable under RLS, so this runs on the owner connection
 * after the permission check, with an audit row (D-113). A policy's "last updated" date moves
 * only when its text changes.
 */
export async function saveSiteContent(
  ctx: AdminContext,
  input: SiteContentInput,
  now = new Date(),
): Promise<SiteContent> {
  assertCan(ctx.actor, 'content.write');
  const parsed = siteContentSchema.safeParse(input);
  if (!parsed.success) {
    throw invalid('site content is not valid', {
      fields: parsed.error.issues.map((i) => i.path.join('.')),
    });
  }
  const next = parsed.data;
  return withServiceTx(ctx.db, async (tx) => {
    const [row] = await tx
      .select({ value: schema.settings.value })
      .from(schema.settings)
      .where(sql`${schema.settings.key} = ${SITE_CONTENT_KEY}`)
      .for('update');
    const before = siteContentSchema.safeParse(row?.value ?? {});
    const prev = before.success ? before.data : siteContentSchema.parse({});
    const today = istParts(now).date;
    for (const k of POLICY_KEYS) {
      const p = next.policies[k];
      p.updated = p.body === prev.policies[k].body ? prev.policies[k].updated : p.body ? today : '';
    }
    await tx
      .insert(schema.settings)
      .values({
        key: SITE_CONTENT_KEY,
        value: next,
        description: 'Footer, contact details, business details and policy pages (D-113)',
        updatedBy: ctx.actor.userId,
      })
      .onConflictDoUpdate({
        target: schema.settings.key,
        set: { value: next, updatedBy: ctx.actor.userId, updatedAt: sql`now()` },
      });
    await writeAudit(tx, {
      actorType: 'user',
      actorId: ctx.actor.userId,
      action: 'site_content.update',
      entityType: 'setting',
      entityId: null,
      before: summary(prev),
      after: summary(next),
      ip: ctx.ip ?? null,
      userAgent: ctx.userAgent ?? null,
    });
    return next;
  });
}

/** Audit view: the short fields in full, policies by length and date only. */
function summary(c: SiteContent) {
  return {
    footerBlurb: c.footerBlurb,
    contact: c.contact,
    business: c.business,
    policies: Object.fromEntries(
      POLICY_KEYS.map((k) => [
        k,
        { chars: c.policies[k].body.length, updated: c.policies[k].updated },
      ]),
    ),
  };
}
