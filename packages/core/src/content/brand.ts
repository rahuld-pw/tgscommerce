import { createHash } from 'node:crypto';
import { type Executor, schema, sql, withServiceTx, writeAudit } from '@gk/db';
import { sniffImageType } from '@gk/storage';
import {
  LOGO_TYPES,
  type LogoType,
  MAX_LOGO_BYTES,
  type SiteBrand,
  siteBrandSchema,
} from '@gk/validators';
import type { AdminContext } from '../admin/tx';
import { assertCan } from '../authz';
import { invalid } from '../errors';

export const SITE_BRAND_KEY = 'site_brand';

/** Saved shop name and logo, or the defaults (built-in name, default mark). */
export async function getSiteBrand(db: Executor): Promise<SiteBrand> {
  const [row] = await db
    .select({ value: schema.settings.value })
    .from(schema.settings)
    .where(sql`${schema.settings.key} = ${SITE_BRAND_KEY}`);
  const parsed = siteBrandSchema.safeParse(row?.value ?? {});
  return parsed.success ? parsed.data : siteBrandSchema.parse({});
}

export interface SiteBrandInput {
  shopName: string;
  showName: boolean;
  /** New logo bytes; `null` removes the logo; leave out to keep the current one. */
  logo?: Uint8Array | null;
}

/** Check an uploaded logo: PNG, JPEG or WebP by its bytes, at most MAX_LOGO_BYTES. */
export function checkLogo(bytes: Uint8Array): NonNullable<SiteBrand['logo']> {
  if (bytes.byteLength === 0) throw invalid('empty file');
  if (bytes.byteLength > MAX_LOGO_BYTES) throw invalid('logo too large');
  const type = sniffImageType(bytes);
  if (!type || !(LOGO_TYPES as readonly string[]).includes(type)) {
    throw invalid('unsupported logo type');
  }
  return {
    type: type as LogoType,
    data: Buffer.from(bytes).toString('base64'),
    version: createHash('sha256').update(bytes).digest('hex').slice(0, 16),
  };
}

/**
 * Save the shop name and logo (D-122). Like site content (D-113), central admins may edit it,
 * so it runs on the owner connection after the permission check, with an audit row that
 * records the logo's type, size and hash, not its bytes.
 */
export async function saveSiteBrand(ctx: AdminContext, input: SiteBrandInput): Promise<SiteBrand> {
  assertCan(ctx.actor, 'content.write');
  const newLogo = input.logo ? checkLogo(input.logo) : input.logo;
  return withServiceTx(ctx.db, async (tx) => {
    const [row] = await tx
      .select({ value: schema.settings.value })
      .from(schema.settings)
      .where(sql`${schema.settings.key} = ${SITE_BRAND_KEY}`)
      .for('update');
    const before = siteBrandSchema.safeParse(row?.value ?? {});
    const prev = before.success ? before.data : siteBrandSchema.parse({});
    const parsed = siteBrandSchema.safeParse({
      shopName: input.shopName,
      showName: input.showName,
      logo: newLogo === undefined ? prev.logo : newLogo,
    });
    if (!parsed.success) {
      throw invalid('shop name is not valid', {
        fields: parsed.error.issues.map((i) => i.path.join('.')),
      });
    }
    const next = parsed.data;
    await tx
      .insert(schema.settings)
      .values({
        key: SITE_BRAND_KEY,
        value: next,
        description: 'Shop name and logo (D-122)',
        updatedBy: ctx.actor.userId,
      })
      .onConflictDoUpdate({
        target: schema.settings.key,
        set: { value: next, updatedBy: ctx.actor.userId, updatedAt: sql`now()` },
      });
    await writeAudit(tx, {
      actorType: 'user',
      actorId: ctx.actor.userId,
      action: 'site_brand.update',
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

function summary(b: SiteBrand) {
  return {
    shopName: b.shopName,
    showName: b.showName,
    logo: b.logo
      ? {
          type: b.logo.type,
          bytes: Buffer.from(b.logo.data, 'base64').byteLength,
          version: b.logo.version,
        }
      : null,
  };
}
