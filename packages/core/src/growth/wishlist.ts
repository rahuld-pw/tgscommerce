import { randomBytes } from 'node:crypto';
import { type Database, schema, sql, withServiceTx } from '@gk/db';
import { type WishlistAddInput, wishlistAddSchema } from '@gk/validators';
import { type ProductCard, listProducts } from '../catalog/queries';
import { invalid, notFound } from '../errors';
import { enqueueNotices, type Notice } from '../notifications/enqueue';

/**
 * Wishlists (DECISIONS D-181). A parent saves products, for themselves or for one child
 * (`student_profiles`). Each list (parent + child, or parent alone) can be shared by a short
 * link `/w/<code>`; family who open it see the items with today's prices and add them to their
 * own cart (no address, phone or child details are shown, only the first names). A daily job
 * tells the parent once per offer when a saved product goes on offer.
 */
export const WISHLIST_MAX_ITEMS = 200;

export interface WishlistGroup {
  childId: string | null;
  childName: string | null;
  items: (ProductCard & { wishlistItemId: string; savedAt: string })[];
  shareCode: string | null;
}

async function assertChild(db: Database, userId: string, childId: string | null | undefined) {
  if (!childId) return null;
  const [c] = await db
    .select({ id: schema.studentProfiles.id })
    .from(schema.studentProfiles)
    .where(
      sql`${schema.studentProfiles.id} = ${childId} and ${schema.studentProfiles.userId} = ${userId}`,
    );
  if (!c) throw notFound('child');
  return c.id;
}

/** Save a product (again saving it for the same list does nothing). */
export async function addToWishlist(db: Database, userId: string, raw: WishlistAddInput) {
  const input = wishlistAddSchema.parse(raw);
  const childId = await assertChild(db, userId, input.childId);
  const [p] = await db
    .select({ id: schema.products.id, status: schema.products.status })
    .from(schema.products)
    .where(sql`${schema.products.id} = ${input.productId}`);
  if (!p || p.status !== 'active') throw notFound('product');
  return withServiceTx(db, async (tx) => {
    const [n] = (await tx.execute(sql`
      select count(*)::int as n from ${schema.wishlistItems} where user_id = ${userId}`)) as unknown as {
      n: number;
    }[];
    if (Number(n?.n ?? 0) >= WISHLIST_MAX_ITEMS)
      throw invalid('your saved list is full; remove a few items first');
    await tx.execute(sql`
      insert into ${schema.wishlistItems} (user_id, student_profile_id, product_id)
      values (${userId}, ${childId}, ${p.id}) on conflict do nothing`);
    return { saved: true };
  });
}

/** Remove one saved item, or a product from every list when `productId` is given. */
export async function removeFromWishlist(
  db: Database,
  userId: string,
  target: { itemId: string } | { productId: string; childId?: string | null },
) {
  await withServiceTx(db, (tx) =>
    'itemId' in target
      ? tx.execute(sql`
          delete from ${schema.wishlistItems} where id = ${target.itemId} and user_id = ${userId}`)
      : tx.execute(sql`
          delete from ${schema.wishlistItems}
           where user_id = ${userId} and product_id = ${target.productId}
             ${target.childId !== undefined ? sql`and student_profile_id is not distinct from ${target.childId ?? null}::uuid` : sql``}`),
  );
}

/** Products the user saved (any list), for heart buttons on cards. */
export async function savedProductIds(db: Database, userId: string): Promise<string[]> {
  const rows = (await db.execute(sql`
    select distinct product_id from ${schema.wishlistItems} where user_id = ${userId}`)) as unknown as {
    product_id: string;
  }[];
  return rows.map((r) => r.product_id);
}

async function cardsFor(db: Database, ids: string[], pincode: string | null) {
  if (!ids.length) return new Map<string, ProductCard>();
  const res = await listProducts(db, { ids, pageSize: 60 }, { pincode });
  const more =
    ids.length > 60
      ? await listProducts(db, { ids: ids.slice(60), pageSize: 60 }, { pincode })
      : null;
  return new Map([...res.items, ...(more?.items ?? [])].map((c) => [c.id, c]));
}

/** The user's lists: one per child they saved for, plus their own, with live prices. */
export async function myWishlist(
  db: Database,
  userId: string,
  opts: { pincode?: string | null } = {},
): Promise<WishlistGroup[]> {
  const rows = (await db.execute(sql`
    select w.id, w.product_id, w.student_profile_id, w.created_at, c.name as child_name, sh.code
      from ${schema.wishlistItems} w
      left join ${schema.studentProfiles} c on c.id = w.student_profile_id
      left join ${schema.wishlistShares} sh on sh.user_id = w.user_id
           and sh.student_profile_id is not distinct from w.student_profile_id
     where w.user_id = ${userId}
     order by c.name nulls first, w.created_at desc`)) as unknown as {
    id: string;
    product_id: string;
    student_profile_id: string | null;
    created_at: Date | string;
    child_name: string | null;
    code: string | null;
  }[];
  const cards = await cardsFor(
    db,
    [...new Set(rows.map((r) => r.product_id))],
    opts.pincode ?? null,
  );
  const groups = new Map<string, WishlistGroup>();
  for (const r of rows) {
    const card = cards.get(r.product_id);
    if (!card) continue;
    const key = r.student_profile_id ?? '-';
    const g =
      groups.get(key) ??
      ({
        childId: r.student_profile_id,
        childName: r.child_name,
        items: [],
        shareCode: r.code,
      } as WishlistGroup);
    g.items.push({ ...card, wishlistItemId: r.id, savedAt: new Date(r.created_at).toISOString() });
    groups.set(key, g);
  }
  return [...groups.values()];
}

const CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
function newCode(): string {
  const bytes = randomBytes(10);
  return [...bytes].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}

/** The share code of one list (made on first share). */
export async function shareWishlist(db: Database, userId: string, childId: string | null) {
  const child = await assertChild(db, userId, childId);
  return withServiceTx(db, async (tx) => {
    const [have] = (await tx.execute(sql`
      select code from ${schema.wishlistShares}
       where user_id = ${userId} and student_profile_id is not distinct from ${child}::uuid`)) as unknown as {
      code: string;
    }[];
    if (have) return { code: have.code };
    for (let i = 0; i < 5; i++) {
      const code = newCode();
      const rows = (await tx.execute(sql`
        insert into ${schema.wishlistShares} (user_id, student_profile_id, code)
        values (${userId}, ${child}, ${code}) on conflict do nothing returning code`)) as unknown as {
        code: string;
      }[];
      if (rows[0]) return { code: rows[0].code };
    }
    throw invalid('could not make a link; try again');
  });
}

/** Stop sharing a list: the old link stops working. */
export async function unshareWishlist(db: Database, userId: string, childId: string | null) {
  await withServiceTx(db, (tx) =>
    tx.execute(sql`
      delete from ${schema.wishlistShares}
       where user_id = ${userId} and student_profile_id is not distinct from ${childId}::uuid`),
  );
}

export interface SharedWishlist {
  ownerName: string;
  childName: string | null;
  items: ProductCard[];
}

/** A shared list as family see it; counts the visit unless it is a link preview. */
export async function openSharedWishlist(
  db: Database,
  code: string,
  opts: { pincode?: string | null; preview?: boolean } = {},
): Promise<SharedWishlist | null> {
  if (!/^[a-z0-9]{6,20}$/.test(code)) return null;
  const [sh] = (await db.execute(sql`
    select sh.id, sh.user_id, sh.student_profile_id, p.full_name, c.name as child_name
      from ${schema.wishlistShares} sh
      join ${schema.profiles} p on p.id = sh.user_id
      left join ${schema.studentProfiles} c on c.id = sh.student_profile_id
     where sh.code = ${code}`)) as unknown as {
    id: string;
    user_id: string;
    student_profile_id: string | null;
    full_name: string | null;
    child_name: string | null;
  }[];
  if (!sh) return null;
  if (!opts.preview)
    await db.execute(
      sql`update ${schema.wishlistShares} set opens = opens + 1 where id = ${sh.id}`,
    );
  const ids = (
    (await db.execute(sql`
      select product_id from ${schema.wishlistItems}
       where user_id = ${sh.user_id} and student_profile_id is not distinct from ${sh.student_profile_id}::uuid
       order by created_at desc`)) as unknown as { product_id: string }[]
  ).map((r) => r.product_id);
  const cards = await cardsFor(db, ids, opts.pincode ?? null);
  const first = (s: string | null) => s?.trim().split(/\s+/)[0] || null;
  return {
    ownerName: first(sh.full_name) ?? 'A parent',
    childName: first(sh.child_name),
    items: ids.map((id) => cards.get(id)).filter((c): c is ProductCard => !!c),
  };
}

/**
 * Job `wishlist-offers`: one message per parent listing saved products now on an offer they were
 * not told about yet (each item nudges once per offer campaign). Nudges follow marketing consent.
 */
export async function runWishlistOffers(db: Database, opts: { now?: Date; limit?: number } = {}) {
  const now = opts.now ?? new Date();
  const rows = (await db.execute(sql`
    select w.id, w.user_id, w.product_id, w.nudged_campaign_id
      from ${schema.wishlistItems} w
      join ${schema.products} p on p.id = w.product_id
     where p.status = 'active' and not p.kit_only
       and (w.nudged_at is null or w.nudged_at < ${new Date(now.getTime() - 3 * 86_400_000).toISOString()})
     order by w.user_id
     limit ${opts.limit ?? 5000}`)) as unknown as {
    id: string;
    user_id: string;
    product_id: string;
    nudged_campaign_id: string | null;
  }[];
  if (!rows.length) return { users: 0, items: 0 };
  const cards = await cardsFor(db, [...new Set(rows.map((r) => r.product_id))], null);
  const due = rows.filter((r) => {
    const offer = cards.get(r.product_id)?.offer;
    return offer && offer.campaignId !== r.nudged_campaign_id;
  });
  const byUser = Map.groupBy(due, (r) => r.user_id);
  let items = 0;
  await withServiceTx(db, async (tx) => {
    const notices: Notice[] = [];
    for (const [userId, list] of byUser) {
      const first = cards.get(list[0]!.product_id)!;
      const more = list.length - 1;
      notices.push({
        userId,
        templateKey: 'wishlist.offer',
        payload: {
          title: more > 0 ? `${first.name} and ${more} more` : first.name,
          message: first.offer?.label ?? 'special price',
          path: '/account/wishlist',
        },
        nudge: true,
      });
      for (const r of list) {
        const offer = cards.get(r.product_id)!.offer!;
        await tx.execute(sql`
          update ${schema.wishlistItems}
             set nudged_campaign_id = ${offer.campaignId}, nudged_at = ${now.toISOString()}
           where id = ${r.id}`);
        items++;
      }
    }
    if (notices.length) await enqueueNotices(tx, notices);
  });
  return { users: byUser.size, items };
}

/** How often each product is saved (admin insight; most saved first). */
export async function mostWishedProducts(db: Database, limit = 20) {
  const rows = (await db.execute(sql`
    select p.id, p.name, count(*)::int as saves
      from ${schema.wishlistItems} w join ${schema.products} p on p.id = w.product_id
     group by p.id order by count(*) desc, p.name limit ${limit}`)) as unknown as {
    id: string;
    name: string;
    saves: number;
  }[];
  return rows.map((r) => ({ productId: r.id, name: r.name, saves: Number(r.saves) }));
}

/** Which of the customer's lists hold this product: null = the family list, else child ids. */
export async function wishlistsWith(
  db: Database,
  userId: string,
  productId: string,
): Promise<(string | null)[]> {
  const rows = (await db.execute(sql`
    select student_profile_id from ${schema.wishlistItems}
     where user_id = ${userId} and product_id = ${productId}`)) as unknown as {
    student_profile_id: string | null;
  }[];
  return rows.map((r) => r.student_profile_id);
}
