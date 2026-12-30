import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { schema, sql, type Tx } from '@gk/db';
import { createFakeProvider, fakeCheckoutSignature } from '@gk/payments';
import { addToCart, startCheckout, verifyCheckoutCallback, viewCart } from '../src';
import { db, handle, loc, setStock, sku, WED_10AM } from './helpers';

/**
 * RLS test matrix (SPEC §13, PLAN Phase 10): every table is classified, and each class is
 * checked for every role: anonymous, a stranger customer, the order's customer, staff of the
 * order's location, staff and an agent of another store. Admins see everything by design
 * (`admin_all`). Every check runs in a transaction that is rolled back.
 */
const CLASSES = {
  /** Catalogue and store directory: anyone may read (active rows). */
  public: [
    'booklists',
    'brands',
    'booklist_items',
    'catalog_terms',
    'categories',
    'kit_components',
    'kits',
    'location_service_areas',
    'locations',
    'hero_slides',
    'marketing_popups',
    'sponsored_products',
    'offer_campaigns',
    'offer_scopes',
    'offer_tiers',
    'pincodes',
    'product_grades',
    'product_images',
    'product_relations',
    'product_schools',
    'product_terms',
    'products',
    'product_reviews',
    'schools',
    'shipping_fee_rules',
    'skus',
  ],
  /** The user's own rows, read and write. */
  own: ['addresses', 'carts', 'cart_items', 'push_tokens', 'student_profiles'],
  /** The user's own rows, read only (writes go through server services). */
  ownRead: [
    'auth_sessions',
    'checkout_sessions',
    'coupon_redemptions',
    'institution_accounts',
    'bulk_quotes',
    'bulk_quote_items',
    'loyalty_ledger',
    'notifications',
    'preorders',
    'preorder_items',
    'referrals',
    'profiles',
    'prize_draws',
    'birthday_treats',
    'stock_alerts',
    'store_credits',
    'user_roles',
    'wishlist_items',
    'wishlist_shares',
  ],
  /** Orders and everything under them: the customer, staff of the location, the agent. */
  order: [
    'orders',
    'order_items',
    'shipments',
    'shipment_items',
    'shipment_events',
    'shipment_tracking_events',
    'payments',
    'refunds',
    'returns',
    'return_items',
    'invoices',
    'queue_tokens',
    'size_exchanges',
    'help_requests',
    'help_messages',
    'delivery_proofs',
    'verification_codes',
  ],
  /** Store operations: staff of that location. */
  store: [
    'inventory_levels',
    'inventory_movements',
    'kit_assemblies',
    'purchase_receipts',
    'purchase_receipt_items',
    'stock_transfers',
    'stock_transfer_items',
    'stock_counts',
    'stock_count_items',
    'till_closes',
    'preorder_packs',
    'purchase_orders',
    'purchase_order_items',
    'stock_write_offs',
  ],
  /** Central configuration and logs: admins only. */
  admin: [
    'audit_logs',
    'approval_requests',
    'auth_handoffs',
    'brand_suppliers',
    'campaign_recipients',
    'campaigns',
    'coupon_scopes',
    'coupons',
    'funnel_events',
    'invoice_sequences',
    'notification_templates',
    'payment_checks',
    'payment_links',
    'refill_reminders',
    'search_queries',
    'search_synonyms',
    'settings',
    'sku_location_costs',
    'stock_reservations',
    'store_credit_moves',
    'verification_attempts',
    'webhook_events',
  ],
  /** Server-only tables with RLS on and no policy at all. */
  internal: [
    'delivery_positions',
    'dev_credentials',
    'dev_otps',
    'integration_settings',
    'login_otps',
    'rate_limits',
    'user_credentials',
  ],
} as const;
type Class = keyof typeof CLASSES;
const classOf = new Map<string, Class>(
  (Object.entries(CLASSES) as [Class, readonly string[]][]).flatMap(([c, ts]) =>
    ts.map((t) => [t, c] as [string, Class]),
  ),
);
const tablesIn = (...cs: Class[]) => cs.flatMap((c) => [...CLASSES[c]]);

const PAY_SECRET = 'test-fake-payments-secret';
const PEPPER = 'test-pepper-0123456789abcdef0123456789';

type Who = 'anon' | { userId: string };
class Rollback extends Error {
  constructor(public value: unknown) {
    super('rollback');
  }
}

/** Run `fn` as a role in a transaction that is always rolled back. */
async function as<T>(who: Who, fn: (tx: Tx) => Promise<T>): Promise<T> {
  try {
    await db.transaction(async (tx) => {
      if (who === 'anon') {
        await tx.execute(sql`select set_config('request.jwt.claims', '{"role":"anon"}', true)`);
        await tx.execute(sql`set local role anon`);
      } else {
        const claims = JSON.stringify({ sub: who.userId, role: 'authenticated' });
        await tx.execute(
          sql`select set_config('request.jwt.claims', ${claims}, true), set_config('request.jwt.claim.sub', ${who.userId}, true)`,
        );
        await tx.execute(sql`set local role authenticated`);
      }
      throw new Rollback(await fn(tx));
    });
  } catch (e) {
    if (e instanceof Rollback) return e.value as T;
    throw e;
  }
  throw new Error('unreachable');
}

/** Run one statement in a savepoint; a permission error counts as "nothing happened". */
async function attempt(tx: Tx, q: ReturnType<typeof sql>): Promise<number | 'denied'> {
  try {
    return await tx.transaction(async (sp) => {
      const r = (await sp.execute(q)) as unknown as { count: number };
      return r.count;
    });
  } catch (e) {
    // 42501 = insufficient_privilege: grants, RLS WITH CHECK, append-only triggers.
    const code = (e as { cause?: { code?: string } }).cause?.code;
    if (code === '42501') return 'denied';
    throw e;
  }
}

/** Rows the role can see; a table the role may not read at all (no grant) counts as 0. */
const count = async (tx: Tx, table: string, where = sql`true`): Promise<number> => {
  try {
    // A savepoint, so a permission error does not abort the surrounding transaction.
    return await tx.transaction(
      async (sp) =>
        (
          (await sp.execute(
            sql`select count(*)::int as n from ${sql.identifier(table)} where ${where}`,
          )) as unknown as { n: number }[]
        )[0]!.n,
    );
  } catch (e) {
    if ((e as { cause?: { code?: string } }).cause?.code === '42501') return 0;
    throw e;
  }
};

async function userByEmail(email: string) {
  const [u] = (await db.execute(
    sql`select id from profiles where email = ${email}`,
  )) as unknown as { id: string }[];
  if (!u) throw new Error(`no ${email}`);
  return u.id;
}

let tables: string[] = [];
const o = { customer: '', stranger: '', orderId: '', shipmentId: '' };
const staff = { here: '', other: '', agentOther: '' };
let otherLocations: string[] = [];

beforeAll(async () => {
  tables = (
    (await db.execute(sql`
      select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r' order by 1`)) as unknown as {
      relname: string;
    }[]
  ).map((r) => r.relname);

  // A real Mumbai courier order from the warehouse, so order tables hold rows to protect.
  const deps = { db, payments: createFakeProvider({ secret: PAY_SECRET }), pepper: PEPPER };
  await setStock('crayons-24', { 'cwh-blr': 20 });
  o.customer = randomUUID();
  o.stranger = randomUUID();
  const phone = () => `+9193${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
  await db.insert(schema.profiles).values([
    { id: o.customer, phone: phone(), fullName: 'RLS Owner' },
    { id: o.stranger, phone: phone(), fullName: 'RLS Stranger' },
  ]);
  const [a] = await db
    .insert(schema.addresses)
    .values({
      userId: o.customer,
      name: 'RLS Owner',
      phone: '+919300000000',
      line1: '1 Marine Drive',
      city: 'Mumbai',
      state: 'Maharashtra',
      pincode: '400001',
    })
    .returning();
  await addToCart(db, { userId: o.customer }, { skuId: sku('crayons-24'), quantity: 1 });
  expect(
    (await viewCart(db, { userId: o.customer }, { pincode: '400001', now: WED_10AM })).ready,
  ).toBe(true);
  const s = await startCheckout(deps, {
    userId: o.customer,
    addressId: a!.id,
    idempotencyKey: randomUUID(),
    now: WED_10AM,
  });
  const pid = `pay_${randomUUID().slice(0, 14)}`;
  const r = await verifyCheckoutCallback(deps, o.customer, {
    sessionId: s.sessionId,
    providerOrderId: s.payment!.providerOrderId,
    providerPaymentId: pid,
    signature: fakeCheckoutSignature(PAY_SECRET, s.payment!.providerOrderId, pid),
  });
  o.orderId = r.orderId!;
  const [ship] = await db
    .select({ id: schema.shipments.id, locationId: schema.shipments.locationId })
    .from(schema.shipments)
    .where(sql`${schema.shipments.orderId} = ${o.orderId}`);
  o.shipmentId = ship!.id;
  expect(ship!.locationId).toBe(loc('cwh-blr'));

  staff.here = await userByEmail('staff.cwh-blr@penpencil.test');
  staff.other = await userByEmail('staff.gk-blr-n@penpencil.test');
  staff.agentOther = await userByEmail('agent.gk-blr-n@penpencil.test');
  otherLocations = (
    (await db.execute(sql`select id from locations where code = 'GK-BLR-N'`)) as unknown as {
      id: string;
    }[]
  ).map((r) => r.id);
  expect(otherLocations).toHaveLength(1);
});
afterAll(() => handle.close());

describe('RLS catalogue', () => {
  it('classifies every table (a new table must be reviewed and added here)', () => {
    expect([...tables].sort()).toEqual([...classOf.keys()].sort());
  });

  it('has RLS on every table, and only internal tables lack policies', async () => {
    const rows = (await db.execute(sql`
      select c.relname, c.relrowsecurity as rls,
             (select count(*) from pg_policy p where p.polrelid = c.oid)::int as policies
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r'`)) as unknown as {
      relname: string;
      rls: boolean;
      policies: number;
    }[];
    expect(rows.filter((r) => !r.rls).map((r) => r.relname)).toEqual([]);
    expect(
      rows
        .filter((r) => r.policies === 0)
        .map((r) => r.relname)
        .sort(),
    ).toEqual([...CLASSES.internal].sort());
  });

  it('gives no role TRUNCATE, and anon no write privilege anywhere', async () => {
    const [r] = (await db.execute(sql`
      select count(*) filter (where has_table_privilege('authenticated', c.oid, 'TRUNCATE')
                                 or has_table_privilege('anon', c.oid, 'TRUNCATE'))::int as truncate,
             count(*) filter (where has_table_privilege('anon', c.oid, 'INSERT')
                                 or has_table_privilege('anon', c.oid, 'UPDATE')
                                 or has_table_privilege('anon', c.oid, 'DELETE'))::int as anon_write
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r'`)) as unknown as {
      truncate: number;
      anon_write: number;
    }[];
    expect(r).toEqual({ truncate: 0, anon_write: 0 });
  });
});

describe('RLS reads', () => {
  it('anonymous visitors see only the public catalogue', async () => {
    const seen = await as('anon', async (tx) => {
      const out: Record<string, number> = {};
      for (const t of tables) out[t] = await count(tx, t);
      return out;
    });
    for (const t of tablesIn('own', 'ownRead', 'order', 'store', 'admin', 'internal'))
      expect([t, seen[t]]).toEqual([t, 0]);
    for (const t of ['products', 'skus', 'categories', 'locations', 'pincodes'])
      expect(seen[t]).toBeGreaterThan(0);
  });

  it('a stranger customer sees only their own rows', async () => {
    const seen = await as({ userId: o.stranger }, async (tx) => {
      const out: Record<string, number> = {};
      for (const t of tablesIn('order', 'store', 'admin', 'internal')) out[t] = await count(tx, t);
      for (const t of tablesIn('own', 'ownRead')) {
        const col = t === 'profiles' ? 'id' : 'user_id';
        const others: Record<string, ReturnType<typeof sql>> = {
          cart_items: sql`cart_id not in (select id from carts where user_id = ${o.stranger})`,
          preorder_items: sql`preorder_id not in (select id from preorders where user_id = ${o.stranger})`,
          bulk_quote_items: sql`quote_id not in (select id from bulk_quotes where user_id = ${o.stranger})`,
          referrals: sql`referrer_id <> ${o.stranger} and referee_id <> ${o.stranger}`,
        };
        out[t] = await count(tx, t, others[t] ?? sql`${sql.identifier(col)} <> ${o.stranger}`);
      }
      return out;
    });
    for (const [t, n] of Object.entries(seen)) expect([t, n]).toEqual([t, 0]);
  });

  it("the order's customer sees their order, shipment and payment", async () => {
    const seen = await as({ userId: o.customer }, async (tx) => ({
      orders: await count(tx, 'orders', sql`id = ${o.orderId}`),
      shipments: await count(tx, 'shipments', sql`order_id = ${o.orderId}`),
      items: await count(tx, 'order_items', sql`order_id = ${o.orderId}`),
      payments: await count(tx, 'payments', sql`order_id = ${o.orderId}`),
      others: await count(tx, 'orders', sql`user_id <> ${o.customer}`),
    }));
    expect(seen).toEqual({ orders: 1, shipments: 1, items: 1, payments: 1, others: 0 });
  });

  it("staff see their location's shipments; other stores and agents do not", async () => {
    const here = await as({ userId: staff.here }, (tx) =>
      count(tx, 'shipments', sql`id = ${o.shipmentId}`),
    );
    expect(here).toBe(1);
    for (const who of [staff.other, staff.agentOther]) {
      const seen = await as({ userId: who }, async (tx) => ({
        order: await count(tx, 'orders', sql`id = ${o.orderId}`),
        shipment: await count(tx, 'shipments', sql`id = ${o.shipmentId}`),
        items: await count(tx, 'shipment_items', sql`shipment_id = ${o.shipmentId}`),
        events: await count(tx, 'shipment_events', sql`shipment_id = ${o.shipmentId}`),
        payment: await count(tx, 'payments', sql`order_id = ${o.orderId}`),
      }));
      expect(seen).toEqual({ order: 0, shipment: 0, items: 0, events: 0, payment: 0 });
    }
  });

  it('store staff see store tables only for their own locations, and no admin tables', async () => {
    const seen = await as({ userId: staff.other }, async (tx) => {
      const out: Record<string, number> = {};
      for (const t of [
        'inventory_levels',
        'inventory_movements',
        'kit_assemblies',
        'purchase_receipts',
        'stock_counts',
        'till_closes',
        'purchase_orders',
        'stock_write_offs',
        'queue_tokens',
        'size_exchanges',
        'preorder_packs',
        'help_requests',
      ])
        out[t] = await count(
          tx,
          t,
          sql`location_id <> all(${`{${otherLocations.join(',')}}`}::uuid[])`,
        );
      for (const t of tablesIn('admin', 'internal')) out[t] = await count(tx, t);
      return out;
    });
    for (const [t, n] of Object.entries(seen)) expect([t, n]).toEqual([t, 0]);
  });
});

describe('RLS writes', () => {
  /** DELETE and a no-op UPDATE of every table touch no row for a user who owns nothing. */
  async function writes(who: Who, skip: string[] = []) {
    const firstCol = new Map(
      (
        (await db.execute(sql`
          select table_name, column_name from information_schema.columns
           where table_schema = 'public' and is_identity = 'NO' and is_generated = 'NEVER'
           order by ordinal_position desc`)) as unknown as {
          table_name: string;
          column_name: string;
        }[]
      ).map((r) => [r.table_name, r.column_name]),
    );
    return as(who, async (tx) => {
      const out: Record<string, [number | 'denied', number | 'denied']> = {};
      for (const t of tables) {
        if (skip.includes(t)) continue;
        const c = sql.identifier(firstCol.get(t)!);
        out[t] = [
          await attempt(tx, sql`update ${sql.identifier(t)} set ${c} = ${c}`),
          await attempt(tx, sql`delete from ${sql.identifier(t)}`),
        ];
      }
      return out;
    });
  }
  const touched = (r: Record<string, [number | 'denied', number | 'denied']>) =>
    Object.entries(r).filter(
      ([, [u, d]]) => (u !== 'denied' && u > 0) || (d !== 'denied' && d > 0),
    );

  it('anonymous visitors cannot change anything', async () => {
    expect(touched(await writes('anon'))).toEqual([]);
  });

  it('a stranger customer cannot change anyone else’s rows', async () => {
    // Their own profile row is theirs; everything else must be untouched.
    expect(touched(await writes({ userId: o.stranger }, ['profiles']))).toEqual([]);
  });

  it('staff of another store cannot change this order or central data', async () => {
    // Their own store's counts are theirs to edit (store_all); profiles / roles are their own.
    const r = await writes({ userId: staff.other }, [
      'stock_counts',
      'stock_count_items',
      'profiles',
    ]);
    expect(touched(r)).toEqual([]);
  });

  it('customers may edit only harmless profile columns', async () => {
    const r = await as({ userId: o.stranger }, async (tx) => ({
      name: await attempt(
        tx,
        sql`update profiles set full_name = 'New Name' where id = ${o.stranger}`,
      ),
      blocked: await attempt(
        tx,
        sql`update profiles set is_blocked = false where id = ${o.stranger}`,
      ),
      consent: await attempt(
        tx,
        sql`update profiles set marketing_sms_consent = true where id = ${o.stranger}`,
      ),
      phone: await attempt(
        tx,
        sql`update profiles set phone = '+919999999999' where id = ${o.stranger}`,
      ),
      insert: await attempt(
        tx,
        sql`insert into profiles (id, full_name) values (${randomUUID()}, 'x')`,
      ),
    }));
    expect(r).toEqual({
      name: 1,
      blocked: 'denied',
      consent: 'denied',
      phone: 'denied',
      insert: 'denied',
    });
  });

  it('nobody can rewrite the audit trail or the stock ledger', async () => {
    const admin = await userByEmail('admin@penpencil.test');
    const r = await as({ userId: admin }, async (tx) => ({
      audit: await attempt(tx, sql`delete from audit_logs`),
      ledger: await attempt(tx, sql`update inventory_movements set qty_on_hand_delta = 0`),
    }));
    expect(r.audit).toBe('denied');
    expect(r.ledger).toBe('denied'); // append-only trigger
  });
});
