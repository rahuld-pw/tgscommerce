import { releasePack } from './pack-ahead';
import { stockChanged } from '../inventory/ledger';
import { type Database, type Executor, schema, sql, type Tx } from '@gk/db';
import Papa from 'papaparse';
import { resolveAvailability } from '../availability';
import { addToCart, type CartOwner } from '../cart';
import { type AdminContext, adminTx } from '../admin/tx';
import { DomainError, invalid, notFound } from '../errors';
import { enqueueNotices } from '../notifications/enqueue';
import { pricingChanged } from '../pricing/load';
import { offerPrices } from '../pricing/quote';
import { textArray, uuidArray } from '../sql';

/**
 * School booklists and pre-orders (D-128). A booklist is the official list for one school,
 * class and year. Parents add the whole list (or the items they still need) to the cart in one
 * go; while stock is not in, they pre-order it (no payment) and are told when it is.
 */

export const BOOKLIST_STATUSES = ['draft', 'published', 'closed'] as const;
export type BooklistStatus = (typeof BOOKLIST_STATUSES)[number];

export interface BooklistInput {
  schoolId: string;
  grade: number;
  academicYear: string;
  title: string;
  status: BooklistStatus;
  preorderOpen: boolean;
  /** Early-bird discount in basis points (1000 = 10%) until `earlyBirdUntil`. */
  earlyBirdBp?: number | null;
  earlyBirdUntil?: Date | null;
  notes?: string | null;
}

export interface BooklistItemInput {
  skuId: string;
  quantity: number;
  optional: boolean;
  note?: string | null;
}

const YEAR = /^\d{4}-\d{2}$/;

function check(input: BooklistInput) {
  if (!Number.isInteger(input.grade) || input.grade < -2 || input.grade > 12)
    throw invalid('class must be Nursery to Class 12');
  if (!YEAR.test(input.academicYear)) throw invalid('year must look like 2027-28');
  const title = input.title.trim();
  if (title.length < 3 || title.length > 120) throw invalid('title must be 3 to 120 characters');
  if (!(BOOKLIST_STATUSES as readonly string[]).includes(input.status)) throw invalid('bad status');
  const bp = input.earlyBirdBp ?? null;
  if (bp !== null && (!Number.isInteger(bp) || bp < 1 || bp > 5000))
    throw invalid('early-bird discount must be 0.01% to 50%');
  if (bp !== null && !input.earlyBirdUntil) throw invalid('give the early-bird end date');
  return { ...input, title, earlyBirdBp: bp, earlyBirdUntil: bp ? input.earlyBirdUntil! : null };
}

/** Create or update a booklist (lines are set separately). Keeps the early-bird offer in step. */
export async function saveBooklist(
  ctx: AdminContext,
  raw: BooklistInput & { id?: string | null },
): Promise<string> {
  const input = check(raw);
  const id = await adminTx(ctx, 'catalog.write', async (tx, audit) => {
    const values = {
      schoolId: input.schoolId,
      grade: input.grade,
      academicYear: input.academicYear,
      title: input.title,
      status: input.status,
      preorderOpen: input.preorderOpen,
      earlyBirdBp: input.earlyBirdBp,
      earlyBirdUntil: input.earlyBirdUntil,
      notes: input.notes?.trim() || null,
    };
    let id = raw.id ?? null;
    let before: unknown = null;
    if (id) {
      const [row] = await tx
        .select()
        .from(schema.booklists)
        .where(sql`${schema.booklists.id} = ${id}`)
        .for('update');
      if (!row) throw notFound('booklist');
      before = row;
      await tx
        .update(schema.booklists)
        .set({ ...values, updatedAt: new Date() })
        .where(sql`${schema.booklists.id} = ${id}`);
    } else {
      const [row] = await tx
        .insert(schema.booklists)
        .values(values)
        .returning({ id: schema.booklists.id });
      id = row!.id;
    }
    await syncEarlyBird(tx, id);
    await audit({
      action: before ? 'booklist.update' : 'booklist.create',
      entityType: 'booklist',
      entityId: id,
      before,
      after: values,
    });
    return id;
  });
  pricingChanged();
  return id;
}

/** Replace the list's lines (all-or-nothing). */
export async function setBooklistItems(
  ctx: AdminContext,
  booklistId: string,
  items: BooklistItemInput[],
): Promise<number> {
  if (items.length > 80) throw invalid('a booklist holds at most 80 items');
  const seen = new Set<string>();
  for (const i of items) {
    if (!Number.isInteger(i.quantity) || i.quantity < 1 || i.quantity > 50)
      throw invalid('quantity must be 1 to 50');
    if (seen.has(i.skuId)) throw invalid('an item appears twice');
    seen.add(i.skuId);
  }
  const n = await adminTx(ctx, 'catalog.write', async (tx, audit) => {
    const [list] = await tx
      .select({ id: schema.booklists.id })
      .from(schema.booklists)
      .where(sql`${schema.booklists.id} = ${booklistId}`)
      .for('update');
    if (!list) throw notFound('booklist');
    if (items.length) {
      const found = (await tx.execute(
        sql`select id::text from ${schema.skus} where id = any(${uuidArray([...seen])})`,
      )) as unknown as { id: string }[];
      if (found.length !== seen.size) throw invalid('unknown item in the list');
    }
    const before = await tx
      .select()
      .from(schema.booklistItems)
      .where(sql`${schema.booklistItems.booklistId} = ${booklistId}`);
    await tx
      .delete(schema.booklistItems)
      .where(sql`${schema.booklistItems.booklistId} = ${booklistId}`);
    if (items.length)
      await tx.insert(schema.booklistItems).values(
        items.map((i, n) => ({
          booklistId,
          skuId: i.skuId,
          quantity: i.quantity,
          optional: i.optional,
          note: i.note?.trim() || null,
          sort: n,
        })),
      );
    await syncEarlyBird(tx, booklistId);
    await audit({
      action: 'booklist.items',
      entityType: 'booklist',
      entityId: booklistId,
      before: before.map((b) => ({ skuId: b.skuId, quantity: b.quantity, optional: b.optional })),
      after: items,
    });
    return items.length;
  });
  pricingChanged();
  return n;
}

const yes = (v: string | undefined) => /^(y|yes|true|1|optional)$/i.test((v ?? '').trim());

/**
 * Upload a list as CSV: `sku_code,quantity,optional,note` (header row required; quantity
 * defaults to 1). Every row must match a SKU, or nothing changes.
 */
export async function importBooklistCsv(
  ctx: AdminContext,
  booklistId: string,
  csv: string,
): Promise<number> {
  if (csv.length > 200_000) throw invalid('file is too large');
  const parsed = Papa.parse<Record<string, string>>(csv.trim(), {
    header: true,
    skipEmptyLines: true,
    transformHeader: (h) => h.trim().toLowerCase().replace(/\s+/g, '_'),
  });
  if (!parsed.meta.fields?.includes('sku_code')) throw invalid('the CSV needs a sku_code column');
  const rows = parsed.data;
  const codes = [...new Set(rows.map((r) => (r.sku_code ?? '').trim()).filter(Boolean))];
  const found = codes.length
    ? ((await ctx.db.execute(sql`
        select id::text, sku_code from ${schema.skus} where lower(sku_code) = any(${textArray(codes.map((c) => c.toLowerCase()))})`)) as unknown as {
        id: string;
        sku_code: string;
      }[])
    : [];
  const idOf = new Map(found.map((f) => [f.sku_code.toLowerCase(), f.id]));
  const errors: string[] = [];
  const items: BooklistItemInput[] = [];
  rows.forEach((r, n) => {
    const code = (r.sku_code ?? '').trim();
    const id = idOf.get(code.toLowerCase());
    const qty = r.quantity?.trim() ? Number(r.quantity) : 1;
    if (!id) errors.push(`row ${n + 2}: unknown SKU "${code}"`);
    else if (!Number.isInteger(qty) || qty < 1 || qty > 50)
      errors.push(`row ${n + 2}: quantity must be 1 to 50`);
    else items.push({ skuId: id, quantity: qty, optional: yes(r.optional), note: r.note ?? null });
  });
  if (errors.length) throw invalid('the CSV has problems', { errors: errors.slice(0, 20) });
  return setBooklistItems(ctx, booklistId, items);
}

export async function deleteBooklist(ctx: AdminContext, id: string): Promise<void> {
  await adminTx(ctx, 'catalog.write', async (tx, audit) => {
    const [row] = await tx
      .delete(schema.booklists)
      .where(sql`${schema.booklists.id} = ${id}`)
      .returning();
    if (!row) throw notFound('booklist');
    if (row.offerCampaignId)
      await tx
        .delete(schema.offerCampaigns)
        .where(sql`${schema.offerCampaigns.id} = ${row.offerCampaignId}`);
    await audit({ action: 'booklist.delete', entityType: 'booklist', entityId: id, before: row });
  });
  pricingChanged();
}

/**
 * The early-bird discount is an ordinary offer campaign (so prices still come from
 * packages/pricing, rule 5) scoped to the list's SKUs, running from now until the date.
 * Removing the discount, emptying the list or closing it removes the campaign.
 */
async function syncEarlyBird(tx: Tx, booklistId: string) {
  const [b] = await tx
    .select()
    .from(schema.booklists)
    .where(sql`${schema.booklists.id} = ${booklistId}`);
  if (!b) return;
  const skuIds = (
    await tx
      .select({ skuId: schema.booklistItems.skuId })
      .from(schema.booklistItems)
      .where(sql`${schema.booklistItems.booklistId} = ${booklistId}`)
  ).map((r) => r.skuId);
  const wanted =
    b.earlyBirdBp && b.earlyBirdUntil && b.status !== 'closed' && skuIds.length > 0 ? b : null;
  if (!wanted) {
    if (b.offerCampaignId) {
      await tx
        .update(schema.booklists)
        .set({ offerCampaignId: null })
        .where(sql`${schema.booklists.id} = ${booklistId}`);
      await tx
        .delete(schema.offerCampaigns)
        .where(sql`${schema.offerCampaigns.id} = ${b.offerCampaignId}`);
    }
    return;
  }
  if (skuIds.length > 50) throw invalid('an early-bird discount covers at most 50 items');
  let campaignId = b.offerCampaignId;
  const name = `Early bird: ${b.title}`.slice(0, 120);
  if (campaignId) {
    await tx
      .update(schema.offerCampaigns)
      .set({ name, active: b.status === 'published', updatedAt: new Date() })
      .where(sql`${schema.offerCampaigns.id} = ${campaignId}`);
    await tx.delete(schema.offerTiers).where(sql`${schema.offerTiers.campaignId} = ${campaignId}`);
    await tx
      .delete(schema.offerScopes)
      .where(sql`${schema.offerScopes.campaignId} = ${campaignId}`);
  } else {
    const [c] = await tx
      .insert(schema.offerCampaigns)
      .values({
        name,
        description: 'Made by the booklist (D-128); edit it on the booklist page.',
        priority: 10,
        active: b.status === 'published',
      })
      .returning({ id: schema.offerCampaigns.id });
    campaignId = c!.id;
    await tx
      .update(schema.booklists)
      .set({ offerCampaignId: campaignId })
      .where(sql`${schema.booklists.id} = ${booklistId}`);
  }
  const startsAt = new Date(Math.min(Date.now(), b.earlyBirdUntil!.getTime() - 60_000));
  await tx.insert(schema.offerTiers).values({
    campaignId,
    startsAt,
    endsAt: b.earlyBirdUntil!,
    discountType: 'percent',
    value: b.earlyBirdBp!,
    label: `Early bird ${(b.earlyBirdBp! / 100).toFixed(b.earlyBirdBp! % 100 ? 1 : 0)}% off`,
  });
  await tx
    .insert(schema.offerScopes)
    .values(
      skuIds.map((skuId) => ({ campaignId: campaignId!, scope: 'sku' as const, refId: skuId })),
    );
}

// ---------------------------------------------------------------- reads

export interface BooklistSummary {
  id: string;
  schoolId: string;
  schoolName: string;
  schoolSlug: string;
  grade: number;
  academicYear: string;
  title: string;
  status: BooklistStatus;
  preorderOpen: boolean;
  earlyBirdBp: number | null;
  earlyBirdUntil: string | null;
  itemCount: number;
  openPreorders: number;
}

type SummaryRow = {
  id: string;
  school_id: string;
  school_name: string;
  school_slug: string;
  grade: number;
  academic_year: string;
  title: string;
  status: BooklistStatus;
  preorder_open: boolean;
  early_bird_bp: number | null;
  early_bird_until: Date | string | null;
  item_count: number;
  open_preorders: number;
};

const iso = (d: Date | string | null) => (d ? new Date(d).toISOString() : null);

function summary(r: SummaryRow): BooklistSummary {
  return {
    id: r.id,
    schoolId: r.school_id,
    schoolName: r.school_name,
    schoolSlug: r.school_slug,
    grade: Number(r.grade),
    academicYear: r.academic_year,
    title: r.title,
    status: r.status,
    preorderOpen: r.preorder_open,
    earlyBirdBp: r.early_bird_bp,
    earlyBirdUntil: iso(r.early_bird_until),
    itemCount: Number(r.item_count),
    openPreorders: Number(r.open_preorders),
  };
}

async function summaries(db: Executor, where: ReturnType<typeof sql>): Promise<BooklistSummary[]> {
  const rows = (await db.execute(sql`
    select b.id, b.school_id, s.name as school_name, s.slug as school_slug, b.grade,
           b.academic_year, b.title, b.status, b.preorder_open, b.early_bird_bp, b.early_bird_until,
           (select count(*) from ${schema.booklistItems} i where i.booklist_id = b.id)::int as item_count,
           (select count(*) from ${schema.preorders} p
             where p.booklist_id = b.id and p.status in ('open', 'notified'))::int as open_preorders
      from ${schema.booklists} b join ${schema.schools} s on s.id = b.school_id
     where ${where}
     order by s.name, b.grade, b.academic_year desc`)) as unknown as SummaryRow[];
  return rows.map(summary);
}

/** Admin list of every booklist, optionally one school's. */
export function adminBooklists(ctx: AdminContext, schoolId?: string | null) {
  return summaries(ctx.db, schoolId ? sql`b.school_id = ${schoolId}` : sql`true`);
}

/** Published lists for the shop: by school, or by school + class. */
export function publishedBooklists(
  db: Executor,
  filter: { schoolId?: string | null; grade?: number | null } = {},
) {
  return summaries(
    db,
    sql`b.status = 'published' and s.active
      and ${filter.schoolId ? sql`b.school_id = ${filter.schoolId}` : sql`true`}
      and ${filter.grade != null ? sql`b.grade = ${filter.grade}` : sql`true`}`,
  );
}

export interface BooklistLine {
  skuId: string;
  skuCode: string;
  productName: string;
  productSlug: string;
  title: string;
  imageKey: string | null;
  isKit: boolean;
  quantity: number;
  optional: boolean;
  note: string | null;
  pricePaise: number;
  mrpPaise: number;
  offerLabel: string | null;
  /** With a pincode: can it be ordered there now, and how. */
  available: boolean | null;
  pickupAvailable: boolean | null;
  /** Takes a name for labels (D-130). */
  personalised: boolean;
}

export interface BooklistDetail extends BooklistSummary {
  notes: string | null;
  lines: BooklistLine[];
  /** Sum over lines at today's prices (required lines only, then everything). */
  requiredTotalPaise: number;
  totalPaise: number;
}

/** One list with prices (live offers) and, given a pincode, availability per line. */
export async function booklistDetail(
  db: Executor,
  id: string,
  opts: { pincode?: string | null; includeDrafts?: boolean; now?: Date } = {},
): Promise<BooklistDetail | null> {
  const [head] = await summaries(
    db,
    sql`b.id = ${id} and ${opts.includeDrafts ? sql`true` : sql`b.status = 'published'`}`,
  );
  if (!head) return null;
  const [notesRow] = await db
    .select({ notes: schema.booklists.notes })
    .from(schema.booklists)
    .where(sql`${schema.booklists.id} = ${id}`);
  const rows = (await db.execute(sql`
    select i.sku_id, i.quantity, i.optional, i.note, s.sku_code, s.title, p.name as product_name,
           p.slug, s.price_paise, s.mrp_paise, p.personalised,
           (select storage_key from ${schema.productImages} pi where pi.product_id = p.id order by pi.sort limit 1) as image_key,
           exists (select 1 from ${schema.kits} k where k.sku_id = s.id) as is_kit
      from ${schema.booklistItems} i
      join ${schema.skus} s on s.id = i.sku_id
      join ${schema.products} p on p.id = s.product_id
     where i.booklist_id = ${id} and s.active and p.status = 'active' and not p.kit_only
     order by i.optional, i.sort`)) as unknown as {
    sku_id: string;
    quantity: number;
    optional: boolean;
    note: string | null;
    sku_code: string;
    title: string;
    product_name: string;
    slug: string;
    price_paise: number;
    mrp_paise: number;
    image_key: string | null;
    is_kit: boolean;
    personalised: boolean;
  }[];
  const skuIds = rows.map((r) => r.sku_id);
  const prices = await offerPrices(db, skuIds, opts.now ?? new Date());
  const avail = opts.pincode
    ? new Map(
        (
          await resolveAvailability(
            db,
            rows.map((r) => ({ skuId: r.sku_id, quantity: r.quantity })),
            opts.pincode,
            { now: opts.now },
          )
        ).items.map((a) => [a.skuId, a]),
      )
    : null;
  const lines: BooklistLine[] = rows.map((r) => {
    const p = prices.get(r.sku_id);
    const a = avail?.get(r.sku_id);
    return {
      skuId: r.sku_id,
      skuCode: r.sku_code,
      productName: r.product_name,
      productSlug: r.slug,
      title: r.title,
      imageKey: r.image_key,
      isKit: r.is_kit,
      quantity: Number(r.quantity),
      optional: r.optional,
      note: r.note,
      pricePaise: p?.pricePaise ?? Number(r.price_paise),
      mrpPaise: p?.mrpPaise ?? Number(r.mrp_paise),
      offerLabel: p?.offer?.label ?? null,
      available: avail ? !!a?.serviceable : null,
      pickupAvailable: avail ? (a?.pickupLocations.length ?? 0) > 0 : null,
      personalised: r.personalised,
    };
  });
  const sum = (ls: BooklistLine[]) => ls.reduce((s, l) => s + l.pricePaise * l.quantity, 0);
  return {
    ...head,
    notes: notesRow?.notes ?? null,
    lines,
    requiredTotalPaise: sum(lines.filter((l) => !l.optional)),
    totalPaise: sum(lines),
  };
}

/** Raw lines for the admin editor (inactive SKUs included). */
export async function booklistItemsForEdit(ctx: AdminContext, id: string) {
  return (await ctx.db.execute(sql`
    select i.sku_id, s.sku_code, p.name as product_name, s.title, i.quantity, i.optional, i.note
      from ${schema.booklistItems} i
      join ${schema.skus} s on s.id = i.sku_id
      join ${schema.products} p on p.id = s.product_id
     where i.booklist_id = ${id} order by i.sort`)) as unknown as {
    sku_id: string;
    sku_code: string;
    product_name: string;
    title: string;
    quantity: number;
    optional: boolean;
    note: string | null;
  }[];
}

// ---------------------------------------------------------------- add to cart

export interface BooklistCartResult {
  added: number;
  /** Lines that cannot be ordered here now (pre-order them). */
  missing: string[];
}

/**
 * Put the chosen lines of a published list into the cart, each with its list quantity: pickup
 * at a city store when the shopper prefers it (or delivery is impossible), else delivery.
 * Lines that are not available here are left out and returned in `missing`.
 */
export async function addBooklistToCart(
  db: Database,
  owner: CartOwner,
  input: {
    booklistId: string;
    skuIds?: readonly string[] | null;
    pincode: string | null;
    prefer?: 'pickup' | 'delivery';
    /** Child's name for personalised lines (name labels). */
    personalisation?: string | null;
    /** Converting a pre-order: it is marked converted (owner must match). */
    preorderId?: string | null;
    userId?: string | null;
    now?: Date;
  },
): Promise<BooklistCartResult> {
  if (!input.pincode) throw new DomainError('location_required', 'choose your location first', 422);
  const detail = await booklistDetail(db, input.booklistId, { now: input.now });
  if (!detail) throw notFound('booklist');
  const wanted = input.skuIds ? new Set(input.skuIds) : null;
  const lines = detail.lines.filter((l) => (wanted ? wanted.has(l.skuId) : !l.optional));
  if (!lines.length) throw invalid('choose at least one item');
  const personalised = new Set(
    (
      (await db.execute(sql`
        select s.id::text from ${schema.skus} s join ${schema.products} p on p.id = s.product_id
         where s.id = any(${uuidArray(lines.map((l) => l.skuId))}) and p.personalised`)) as unknown as {
        id: string;
      }[]
    ).map((r) => r.id),
  );
  // Ordering a packed pre-order (D-170): free its bag, then pick it up at that store.
  let packStore: string | null = null;
  if (input.preorderId && input.userId) {
    const freed = await db.transaction(async (tx) => {
      const [own] = (await tx.execute(sql`
        select id from ${schema.preorders}
         where id = ${input.preorderId} and user_id = ${input.userId}
           and status in ('open', 'notified') for update`)) as unknown as { id: string }[];
      return own
        ? releasePack(tx, own.id, 'ordered', { actorType: 'user', actorId: input.userId })
        : null;
    });
    if (freed) {
      packStore = freed.locationId;
      stockChanged(freed.skuIds);
    }
  }
  const avail = await resolveAvailability(
    db,
    lines.map((l) => ({ skuId: l.skuId, quantity: l.quantity })),
    input.pincode,
    { now: input.now, fresh: !!packStore },
  );
  const byId = new Map(avail.items.map((a) => [a.skuId, a]));
  const missing: string[] = [];
  let added = 0;
  for (const l of lines) {
    const a = byId.get(l.skuId);
    if (!a?.serviceable || a.maxQuantity < l.quantity) {
      missing.push(l.skuId);
      continue;
    }
    const fromPack = packStore
      ? a.pickupLocations.find((p) => p.locationId === packStore && p.available >= l.quantity)
      : undefined;
    const pickup = fromPack ?? a.pickupLocations.find((p) => p.available >= l.quantity);
    const usePickup =
      !!pickup && (!!fromPack || input.prefer === 'pickup' || a.deliveryOptions.length === 0);
    try {
      await addToCart(db, owner, {
        skuId: l.skuId,
        quantity: l.quantity,
        fulfilment: usePickup ? 'pickup' : 'delivery',
        pickupLocationId: usePickup ? pickup!.locationId : null,
        personalisation: personalised.has(l.skuId) ? (input.personalisation ?? null) : null,
      });
    } catch (e) {
      // Already holding all there is (D-207): report it like any missing item.
      if (
        e instanceof DomainError &&
        (e.code === 'out_of_stock' || e.code === 'not_enough_stock')
      ) {
        missing.push(l.skuId);
        continue;
      }
      throw e;
    }
    added += 1;
  }
  if (input.preorderId && input.userId && added > 0)
    await db.execute(sql`
      update ${schema.preorders} set status = 'converted', converted_at = now(), updated_at = now()
       where id = ${input.preorderId} and user_id = ${input.userId} and status in ('open', 'notified')`);
  return { added, missing };
}

// ---------------------------------------------------------------- pre-orders

export interface PreorderView {
  id: string;
  booklistId: string;
  booklistTitle: string;
  schoolName: string;
  grade: number;
  studentName: string | null;
  status: 'open' | 'notified' | 'converted' | 'cancelled';
  createdAt: string;
  items: { skuId: string; title: string; quantity: number }[];
}

/**
 * Pre-order (no payment) the chosen lines of a list that takes pre-orders. One live pre-order
 * per list, user and child: a second one replaces its lines.
 */
export async function createPreorder(
  db: Database,
  userId: string,
  input: { booklistId: string; skuIds?: readonly string[] | null; studentId?: string | null },
): Promise<string> {
  return db.transaction(async (tx) => {
    const [b] = await tx
      .select()
      .from(schema.booklists)
      .where(sql`${schema.booklists.id} = ${input.booklistId}`);
    if (!b || b.status !== 'published') throw notFound('booklist');
    if (!b.preorderOpen)
      throw new DomainError('preorders_closed', 'this list is not taking pre-orders', 422);
    if (input.studentId) {
      const [st] = await tx
        .select({ id: schema.studentProfiles.id })
        .from(schema.studentProfiles)
        .where(
          sql`${schema.studentProfiles.id} = ${input.studentId} and ${schema.studentProfiles.userId} = ${userId}`,
        );
      if (!st) throw notFound('child');
    }
    const items = await tx
      .select()
      .from(schema.booklistItems)
      .where(sql`${schema.booklistItems.booklistId} = ${b.id}`);
    const wanted = input.skuIds ? new Set(input.skuIds) : null;
    const chosen = items.filter((i) => (wanted ? wanted.has(i.skuId) : !i.optional));
    if (!chosen.length) throw invalid('choose at least one item');
    const [existing] = (await tx.execute(sql`
      select id from ${schema.preorders}
       where booklist_id = ${b.id} and user_id = ${userId} and status in ('open', 'notified')
         and student_id is not distinct from ${input.studentId ?? null}::uuid
       for update`)) as unknown as { id: string }[];
    let id = existing?.id;
    if (id) {
      await tx.delete(schema.preorderItems).where(sql`${schema.preorderItems.preorderId} = ${id}`);
      await tx
        .update(schema.preorders)
        .set({ status: 'open', notifiedAt: null, updatedAt: new Date() })
        .where(sql`${schema.preorders.id} = ${id}`);
    } else {
      const [row] = await tx
        .insert(schema.preorders)
        .values({ booklistId: b.id, userId, studentId: input.studentId ?? null })
        .returning({ id: schema.preorders.id });
      id = row!.id;
    }
    await tx
      .insert(schema.preorderItems)
      .values(chosen.map((i) => ({ preorderId: id!, skuId: i.skuId, quantity: i.quantity })));
    await enqueueNotices(tx, [
      {
        userId,
        templateKey: 'preorder.placed',
        payload: { path: `/booklists/${b.id}`, title: b.title },
      },
    ]);
    return id!;
  });
}

export async function cancelPreorder(db: Database, userId: string, id: string): Promise<void> {
  const freed = await db.transaction(async (tx) => {
    const rows = (await tx.execute(sql`
      update ${schema.preorders} set status = 'cancelled', updated_at = now()
       where id = ${id} and user_id = ${userId} and status in ('open', 'notified')
       returning id`)) as unknown as unknown[];
    if (!rows.length) throw notFound('pre-order');
    // A packed bag goes back on the shelf (D-170).
    return releasePack(tx, id, 'cancelled', { actorType: 'user', actorId: userId });
  });
  if (freed) stockChanged(freed.skuIds);
}

export async function myPreorders(db: Executor, userId: string): Promise<PreorderView[]> {
  const rows = (await db.execute(sql`
    select p.id, p.booklist_id, b.title as booklist_title, s.name as school_name, b.grade,
           st.name as student_name, p.status, p.created_at,
           coalesce(json_agg(json_build_object('skuId', i.sku_id, 'title', pr.name || ' ' || sk.title,
             'quantity', i.quantity) order by pr.name) filter (where i.sku_id is not null), '[]') as items
      from ${schema.preorders} p
      join ${schema.booklists} b on b.id = p.booklist_id
      join ${schema.schools} s on s.id = b.school_id
      left join ${schema.studentProfiles} st on st.id = p.student_id
      left join ${schema.preorderItems} i on i.preorder_id = p.id
      left join ${schema.skus} sk on sk.id = i.sku_id
      left join ${schema.products} pr on pr.id = sk.product_id
     where p.user_id = ${userId} and p.status <> 'cancelled'
     group by p.id, b.title, s.name, b.grade, st.name
     order by p.created_at desc
     limit 50`)) as unknown as {
    id: string;
    booklist_id: string;
    booklist_title: string;
    school_name: string;
    grade: number;
    student_name: string | null;
    status: PreorderView['status'];
    created_at: Date | string;
    items: PreorderView['items'];
  }[];
  return rows.map((r) => ({
    id: r.id,
    booklistId: r.booklist_id,
    booklistTitle: r.booklist_title,
    schoolName: r.school_name,
    grade: Number(r.grade),
    studentName: r.student_name,
    status: r.status,
    createdAt: new Date(r.created_at).toISOString(),
    items: r.items.map((i) => ({ ...i, quantity: Number(i.quantity) })),
  }));
}

/** Pre-order demand per item of a list against what is in stock now (all locations). */
export async function preorderDemand(ctx: AdminContext, booklistId: string) {
  return (await ctx.db.execute(sql`
    select sk.sku_code, pr.name || ' ' || sk.title as title,
           coalesce(sum(i.quantity) filter (where p.status in ('open', 'notified')), 0)::int as wanted,
           count(distinct p.id) filter (where p.status in ('open', 'notified'))::int as families,
           coalesce((select sum(greatest(il.on_hand - il.reserved, 0)) from ${schema.inventoryLevels} il
                     where il.sku_id = bi.sku_id), 0)::int as available
      from ${schema.booklistItems} bi
      join ${schema.skus} sk on sk.id = bi.sku_id
      join ${schema.products} pr on pr.id = sk.product_id
      left join ${schema.preorderItems} i on i.sku_id = bi.sku_id
      left join ${schema.preorders} p on p.id = i.preorder_id and p.booklist_id = bi.booklist_id
     where bi.booklist_id = ${booklistId}
     group by bi.sku_id, sk.sku_code, pr.name, sk.title, bi.sort
     order by bi.sort`)) as unknown as {
    sku_code: string;
    title: string;
    wanted: number;
    families: number;
    available: number;
  }[];
}

/**
 * Stock is in: tell every open pre-order of the list (one notice each, with a link that puts
 * their lines in the cart). Returns how many were told.
 */
export async function releasePreorders(ctx: AdminContext, booklistId: string): Promise<number> {
  return adminTx(ctx, 'catalog.write', async (tx, audit) => {
    const [b] = await tx
      .select()
      .from(schema.booklists)
      .where(sql`${schema.booklists.id} = ${booklistId}`);
    if (!b) throw notFound('booklist');
    const rows = (await tx.execute(sql`
      update ${schema.preorders} set status = 'notified', notified_at = now(), updated_at = now()
       where booklist_id = ${booklistId} and status = 'open'
       returning id, user_id`)) as unknown as { id: string; user_id: string }[];
    await enqueueNotices(
      tx,
      rows.map((r) => ({
        userId: r.user_id,
        templateKey: 'preorder.ready',
        payload: { path: `/booklists/${booklistId}?preorder=${r.id}`, title: b.title },
      })),
    );
    await audit({
      action: 'booklist.preorders_released',
      entityType: 'booklist',
      entityId: booklistId,
      after: { notified: rows.length },
    });
    return rows.length;
  });
}

/** The pre-order's chosen lines, for "add my pre-order to the cart" (owner only). */
export async function preorderSkus(
  db: Executor,
  userId: string,
  preorderId: string,
): Promise<{ booklistId: string; skuIds: string[]; studentName: string | null } | null> {
  const rows = (await db.execute(sql`
    select p.booklist_id, i.sku_id, st.name as student_name
      from ${schema.preorders} p
      join ${schema.preorderItems} i on i.preorder_id = p.id
      left join ${schema.studentProfiles} st on st.id = p.student_id
     where p.id = ${preorderId} and p.user_id = ${userId}
       and p.status in ('open', 'notified')`)) as unknown as {
    booklist_id: string;
    sku_id: string;
    student_name: string | null;
  }[];
  if (!rows.length) return null;
  return {
    booklistId: rows[0]!.booklist_id,
    skuIds: rows.map((r) => r.sku_id),
    studentName: rows[0]!.student_name,
  };
}
