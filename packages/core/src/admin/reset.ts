import { schema, sql, type Tx, withServiceTx, writeAudit } from '@gk/db';
import { invalidateCatalogMeta, invalidateServiceable, invalidateStock } from '../availability';
import { assertCan } from '../authz';
import { searchWordsChanged } from '../catalog/search';
import { invalid } from '../errors';
import { pricingChanged } from '../pricing/load';
import type { AdminContext } from './tx';

/**
 * "Start fresh" (D-197): a super admin empties the shop's data group by group, e.g. after
 * testing. Staff accounts, settings, integration keys, message templates, pincodes and the
 * audit log are always kept.
 */
export const RESET_GROUPS = ['orders', 'stock', 'catalog', 'places', 'customers'] as const;
export type ResetGroup = (typeof RESET_GROUPS)[number];

/** Typed by the admin to confirm. */
export const RESET_PHRASE = 'START FRESH';

/** Clearing a group also clears what still points at it. */
const NEEDS: Record<ResetGroup, ResetGroup[]> = {
  orders: [],
  stock: ['orders'],
  catalog: ['orders', 'stock'],
  places: ['orders', 'stock', 'catalog'],
  customers: ['orders'],
};

/** Emptied with TRUNCATE (append-only ledgers refuse row deletes). */
export const RESET_TABLES: Record<Exclude<ResetGroup, 'customers'>, readonly string[]> = {
  orders: [
    'orders',
    'order_items',
    'shipments',
    'shipment_items',
    'shipment_events',
    'shipment_tracking_events',
    'delivery_proofs',
    'verification_codes',
    'verification_attempts',
    'invoices',
    'payments',
    'refunds',
    'returns',
    'return_items',
    'checkout_sessions',
    'coupon_redemptions',
    'carts',
    'cart_items',
    'payment_links',
    'payment_checks',
    'queue_tokens',
    'size_exchanges',
    'help_requests',
    'help_messages',
    'notifications',
    'store_credits',
    'store_credit_moves',
    'loyalty_ledger',
    'referrals',
    'prize_draws',
    'till_closes',
    'approval_requests',
    'bulk_quotes',
    'bulk_quote_items',
    'institution_accounts',
    'funnel_events',
    'delivery_positions',
    'search_queries',
    'campaigns',
    'campaign_recipients',
    'birthday_treats',
    'refill_reminders',
    'stock_alerts',
    'wishlist_items',
    'wishlist_shares',
    'product_reviews',
    'preorders',
    'preorder_items',
    'preorder_packs',
  ],
  stock: [
    'inventory_levels',
    'inventory_movements',
    'stock_reservations',
    'stock_transfers',
    'stock_transfer_items',
    'stock_counts',
    'stock_count_items',
    'purchase_receipts',
    'purchase_receipt_items',
    'purchase_orders',
    'purchase_order_items',
    'kit_assemblies',
    'sku_location_costs',
    'stock_write_offs',
  ],
  catalog: [
    'products',
    'skus',
    'product_grades',
    'product_images',
    'product_relations',
    'product_schools',
    'product_terms',
    'kits',
    'kit_components',
    'booklists',
    'booklist_items',
    'categories',
    'brands',
    'brand_suppliers',
    'catalog_terms',
    'offer_campaigns',
    'offer_scopes',
    'offer_tiers',
    'coupons',
    'coupon_scopes',
    'hero_slides',
    'sponsored_products',
    'marketing_popups',
    'search_synonyms',
  ],
  // locations and schools themselves are deleted row by row after these (user_roles and
  // student_profiles, which are kept, point at them).
  places: ['location_service_areas', 'invoice_sequences'],
};

/** Never touched by a reset. */
export const RESET_KEEPS = [
  'profiles',
  'user_roles',
  'user_credentials',
  'auth_sessions',
  'auth_handoffs',
  'login_otps',
  'dev_credentials',
  'dev_otps',
  'addresses',
  'student_profiles',
  'push_tokens',
  'settings',
  'integration_settings',
  'notification_templates',
  'pincodes',
  // Delivery fees are shop set-up, not test data; the cart needs them to quote delivery.
  'shipping_fee_rules',
  'rate_limits',
  'webhook_events',
  'audit_logs',
] as const;

/** The chosen groups plus the ones they need, in RESET_GROUPS order. */
export function resetClosure(groups: readonly string[]): ResetGroup[] {
  const out = new Set<ResetGroup>();
  for (const g of groups) {
    if (!(RESET_GROUPS as readonly string[]).includes(g)) continue;
    out.add(g as ResetGroup);
    for (const n of NEEDS[g as ResetGroup]) out.add(n);
  }
  return RESET_GROUPS.filter((g) => out.has(g));
}

export type ResetCounts = Record<string, number>;

async function count(tx: Tx, table: string): Promise<number> {
  const [r] = (await tx.execute(
    sql`select count(*)::int as n from ${sql.identifier(table)}`,
  )) as unknown as { n: number }[];
  return r?.n ?? 0;
}

/** Row counts per group, for the confirmation screen. */
export async function resetPreview(ctx: AdminContext): Promise<Record<ResetGroup, number>> {
  assertCan(ctx.actor, 'shop.reset');
  return withServiceTx(ctx.db, async (tx) => {
    const out = {} as Record<ResetGroup, number>;
    for (const g of RESET_GROUPS) {
      if (g === 'customers') {
        out[g] = await customerCount(tx);
        continue;
      }
      let n = 0;
      for (const t of RESET_TABLES[g]) n += await count(tx, t);
      if (g === 'places') n += (await count(tx, 'locations')) + (await count(tx, 'schools'));
      out[g] = n;
    }
    return out;
  });
}

/** Accounts with no staff, partner or admin role. */
const CUSTOMER_ONLY = sql`not exists (
  select 1 from user_roles r where r.user_id = profiles.id and r.role <> 'customer')`;

async function customerCount(tx: Tx): Promise<number> {
  const [r] = (await tx.execute(
    sql`select count(*)::int as n from profiles where ${CUSTOMER_ONLY}`,
  )) as unknown as { n: number }[];
  return r?.n ?? 0;
}

/**
 * Empty the chosen groups (and what they need) in one transaction. Super admins only, with
 * the typed phrase. Returns the rows removed per group.
 */
export async function resetShopData(
  ctx: AdminContext,
  input: { groups: readonly string[]; confirm: string },
): Promise<{ groups: ResetGroup[]; removed: Record<ResetGroup, number> }> {
  assertCan(ctx.actor, 'shop.reset');
  if (input.confirm.trim().toUpperCase() !== RESET_PHRASE)
    throw invalid(`type ${RESET_PHRASE} to confirm`);
  const groups = resetClosure(input.groups);
  if (!groups.length) throw invalid('choose what to clear');
  const before = await resetPreview(ctx);
  // The owner connection: TRUNCATE and the kept tables are not open to the admin's role.
  await withServiceTx(ctx.db, async (tx) => {
    const tables = groups.flatMap((g) => (g === 'customers' ? [] : RESET_TABLES[g]));
    if (tables.length)
      await tx.execute(
        sql`truncate table ${sql.join(
          tables.map((t) => sql.identifier(t)),
          sql`, `,
        )}`,
      );
    if (groups.includes('places')) {
      // Store-scoped roles go with their stores; partner roles cascade with their schools.
      await tx.execute(sql`delete from user_roles where location_id is not null`);
      await tx.execute(sql`update student_profiles set school_id = null`);
      await tx.execute(sql`delete from schools`);
      await tx.execute(sql`delete from locations`);
    }
    if (groups.includes('customers'))
      await tx.execute(sql`delete from ${schema.profiles} where ${CUSTOMER_ONLY}`);
    if (groups.includes('orders') && !groups.includes('catalog'))
      await tx.execute(sql`update products set rating_count = 0, rating_sum = 0`);
    await writeAudit(tx, {
      actorType: 'user',
      actorId: ctx.actor.userId,
      action: 'shop.reset',
      entityType: 'shop',
      before,
      after: { groups },
      ip: ctx.ip ?? null,
      userAgent: ctx.userAgent ?? null,
    });
  });
  invalidateCatalogMeta();
  invalidateStock();
  invalidateServiceable();
  pricingChanged();
  searchWordsChanged();
  const removed = {} as Record<ResetGroup, number>;
  for (const g of groups) removed[g] = before[g];
  return { groups, removed };
}
