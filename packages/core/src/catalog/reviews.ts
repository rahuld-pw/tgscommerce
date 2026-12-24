import {
  type Database,
  type Executor,
  schema,
  sql,
  type Tx,
  withServiceTx,
  writeAudit,
} from '@gk/db';
import {
  type ReviewInput,
  reviewInputSchema,
  type ReviewModerateInput,
  reviewModerateSchema,
} from '@gk/validators';
import type { AdminContext } from '../admin/tx';
import { assertCan, can } from '../authz';
import { DomainError, invalid, notFound } from '../errors';

/**
 * Ratings and reviews (DECISIONS D-182). Only a customer who received an item of the product
 * (a delivered shipment line of one of its SKUs) can review it, once; editing sends it back to
 * moderation. Moderators (admins, `reviews.manage`) approve or reject. `products.rating_count`
 * and `rating_sum` hold the approved reviews, kept in step inside the same transaction.
 */
export interface RatingSummary {
  count: number;
  /** 1 decimal place; null with no approved reviews. */
  average: number | null;
  /** Approved reviews by stars, index 0 = 1 star. */
  histogram: [number, number, number, number, number];
}

export interface PublicReview {
  id: string;
  rating: number;
  title: string;
  body: string;
  authorName: string;
  createdAt: string;
}

export interface MyReview extends PublicReview {
  status: 'pending' | 'approved' | 'rejected';
  rejectReason: string | null;
}

export interface ReviewEligibility {
  canReview: boolean;
  /** Why not: `sign_in`, `not_received`. */
  reason: 'sign_in' | 'not_received' | null;
  mine: MyReview | null;
}

/** The order line that lets this customer review this product (first delivered one). */
async function deliveredLine(db: Executor, userId: string, productId: string) {
  const [r] = (await db.execute(sql`
    select oi.id from ${schema.orderItems} oi
      join ${schema.orders} o on o.id = oi.order_id
      join ${schema.skus} k on k.id = oi.sku_id
     where o.user_id = ${userId} and k.product_id = ${productId}
       and exists (select 1 from ${schema.shipmentItems} si join ${schema.shipments} s on s.id = si.shipment_id
                    where si.order_item_id = oi.id and s.status = 'delivered')
     order by o.placed_at limit 1`)) as unknown as { id: string }[];
  return r?.id ?? null;
}

const toMine = (r: Record<string, unknown>): MyReview => ({
  id: r.id as string,
  rating: Number(r.rating),
  title: r.title as string,
  body: r.body as string,
  authorName: r.author_name as string,
  createdAt: new Date(r.created_at as string).toISOString(),
  status: r.status as MyReview['status'],
  rejectReason: (r.reject_reason as string | null) ?? null,
});

export async function reviewEligibility(
  db: Database,
  userId: string | null,
  productId: string,
): Promise<ReviewEligibility> {
  if (!userId) return { canReview: false, reason: 'sign_in', mine: null };
  const [mine] = (await db.execute(sql`
    select * from ${schema.productReviews} where product_id = ${productId} and user_id = ${userId}`)) as unknown as Record<
    string,
    unknown
  >[];
  if (mine) return { canReview: true, reason: null, mine: toMine(mine) };
  const line = await deliveredLine(db, userId, productId);
  return line
    ? { canReview: true, reason: null, mine: null }
    : { canReview: false, reason: 'not_received', mine: null };
}

/** "Priya S." from the profile name; "Customer" when there is none. */
function authorName(full: string | null): string {
  const parts = (full ?? '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'Customer';
  const first = parts[0]!.slice(0, 30);
  return parts.length > 1 ? `${first} ${parts[parts.length - 1]![0]!.toUpperCase()}.` : first;
}

async function adjustRating(tx: Tx, productId: string, countDelta: number, sumDelta: number) {
  if (!countDelta && !sumDelta) return;
  await tx.execute(sql`
    update ${schema.products}
       set rating_count = greatest(rating_count + ${countDelta}, 0),
           rating_sum = greatest(rating_sum + ${sumDelta}, 0)
     where id = ${productId}`);
}

/** Write or change the customer's review; it waits for moderation either way. */
export async function submitReview(db: Database, userId: string, raw: ReviewInput) {
  const input = reviewInputSchema.parse(raw);
  if (input.body && input.body.length < 10)
    throw invalid('write a few more words, or leave the text empty');
  if (/https?:\/\/|www\./i.test(`${input.title} ${input.body}`))
    throw invalid('links are not allowed in reviews');
  return withServiceTx(db, async (tx) => {
    const [existing] = (await tx.execute(sql`
      select id, rating, status from ${schema.productReviews}
       where product_id = ${input.productId} and user_id = ${userId} for update`)) as unknown as {
      id: string;
      rating: number;
      status: string;
    }[];
    const line = existing ? null : await deliveredLine(tx, userId, input.productId);
    if (!existing && !line)
      throw new DomainError('forbidden', 'you can review items once you have received them', 403);
    const [profile] = await tx
      .select({ fullName: schema.profiles.fullName })
      .from(schema.profiles)
      .where(sql`${schema.profiles.id} = ${userId}`);
    const author = authorName(profile?.fullName ?? null);
    let id: string;
    if (existing) {
      if (existing.status === 'approved')
        await adjustRating(tx, input.productId, -1, -Number(existing.rating));
      await tx.execute(sql`
        update ${schema.productReviews}
           set rating = ${input.rating}, title = ${input.title}, body = ${input.body}, author_name = ${author},
               status = 'pending', moderated_by = null, moderated_at = null, reject_reason = null,
               updated_at = now()
         where id = ${existing.id}`);
      id = existing.id;
    } else {
      const [row] = await tx
        .insert(schema.productReviews)
        .values({
          productId: input.productId,
          userId,
          orderItemId: line,
          rating: input.rating,
          title: input.title,
          body: input.body,
          authorName: author,
        })
        .returning({ id: schema.productReviews.id });
      id = row!.id;
    }
    return { id, status: 'pending' as const };
  });
}

/** The customer deletes their review. */
export async function deleteMyReview(db: Database, userId: string, reviewId: string) {
  await withServiceTx(db, async (tx) => {
    const [r] = (await tx.execute(sql`
      delete from ${schema.productReviews} where id = ${reviewId} and user_id = ${userId}
      returning product_id, rating, status`)) as unknown as {
      product_id: string;
      rating: number;
      status: string;
    }[];
    if (!r) throw notFound('review');
    if (r.status === 'approved') await adjustRating(tx, r.product_id, -1, -Number(r.rating));
  });
}

export async function ratingSummary(db: Executor, productId: string): Promise<RatingSummary> {
  const rows = (await db.execute(sql`
    select rating, count(*)::int as n from ${schema.productReviews}
     where product_id = ${productId} and status = 'approved' group by rating`)) as unknown as {
    rating: number;
    n: number;
  }[];
  const histogram: RatingSummary['histogram'] = [0, 0, 0, 0, 0];
  let count = 0;
  let sum = 0;
  for (const r of rows) {
    histogram[Number(r.rating) - 1] = Number(r.n);
    count += Number(r.n);
    sum += Number(r.n) * Number(r.rating);
  }
  return { count, average: count ? Math.round((sum / count) * 10) / 10 : null, histogram };
}

/** Approved reviews of a product, newest first (or most helpful stars first with `sort`). */
export async function productReviews(
  db: Executor,
  productId: string,
  opts: { page?: number; pageSize?: number; sort?: 'newest' | 'highest' | 'lowest' } = {},
): Promise<{
  summary: RatingSummary;
  items: PublicReview[];
  total: number;
  page: number;
  pageSize: number;
}> {
  const page = Math.max(1, Math.floor(opts.page ?? 1));
  const pageSize = Math.min(50, Math.max(1, Math.floor(opts.pageSize ?? 10)));
  const order =
    opts.sort === 'highest'
      ? sql`rating desc, created_at desc`
      : opts.sort === 'lowest'
        ? sql`rating asc, created_at desc`
        : sql`created_at desc`;
  const [summary, rows] = await Promise.all([
    ratingSummary(db, productId),
    db.execute(sql`
      select id, rating, title, body, author_name, created_at from ${schema.productReviews}
       where product_id = ${productId} and status = 'approved'
       order by ${order} limit ${pageSize} offset ${(page - 1) * pageSize}`) as unknown as Promise<
      Record<string, unknown>[]
    >,
  ]);
  return {
    summary,
    total: summary.count,
    page,
    pageSize,
    items: rows.map((r) => ({
      id: r.id as string,
      rating: Number(r.rating),
      title: r.title as string,
      body: r.body as string,
      authorName: r.author_name as string,
      createdAt: new Date(r.created_at as string).toISOString(),
    })),
  };
}

export interface ModerationRow extends MyReview {
  productId: string;
  productName: string;
  productSlug: string;
  moderatedByName: string | null;
}

export async function reviewQueue(
  ctx: AdminContext,
  opts: { status?: 'pending' | 'approved' | 'rejected' } = {},
): Promise<ModerationRow[]> {
  assertCan(ctx.actor, 'reviews.manage');
  const rows = (await ctx.db.execute(sql`
    select r.*, p.name as product_name, p.slug as product_slug, m.full_name as moderated_by_name
      from ${schema.productReviews} r
      join ${schema.products} p on p.id = r.product_id
      left join ${schema.profiles} m on m.id = r.moderated_by
     where r.status = ${opts.status ?? 'pending'}
     order by r.created_at ${opts.status && opts.status !== 'pending' ? sql`desc` : sql`asc`} limit 200`)) as unknown as Record<
    string,
    unknown
  >[];
  return rows.map((r) => ({
    ...toMine(r),
    productId: r.product_id as string,
    productName: r.product_name as string,
    productSlug: r.product_slug as string,
    moderatedByName: (r.moderated_by_name as string | null) ?? null,
  }));
}

export async function pendingReviewCount(ctx: AdminContext): Promise<number> {
  if (!can(ctx.actor, 'reviews.manage')) return 0;
  const [r] = (await ctx.db.execute(sql`
    select count(*)::int as n from ${schema.productReviews} where status = 'pending'`)) as unknown as {
    n: number;
  }[];
  return Number(r?.n ?? 0);
}

/** Approve or reject a review (audited); the product's rating follows. */
export async function moderateReview(
  ctx: AdminContext,
  raw: ReviewModerateInput,
  opts: { now?: Date } = {},
) {
  assertCan(ctx.actor, 'reviews.manage');
  const input = reviewModerateSchema.parse(raw);
  const now = opts.now ?? new Date();
  const to = input.decision === 'approve' ? 'approved' : 'rejected';
  if (to === 'rejected' && !input.reason?.trim())
    throw invalid('give a reason the customer will see');
  await withServiceTx(ctx.db, async (tx) => {
    const [r] = (await tx.execute(sql`
      select id, product_id, rating, status from ${schema.productReviews}
       where id = ${input.reviewId} for update`)) as unknown as {
      id: string;
      product_id: string;
      rating: number;
      status: string;
    }[];
    if (!r) throw notFound('review');
    if (r.status === to) return;
    const rating = Number(r.rating);
    if (r.status === 'approved') await adjustRating(tx, r.product_id, -1, -rating);
    if (to === 'approved') await adjustRating(tx, r.product_id, 1, rating);
    await tx.execute(sql`
      update ${schema.productReviews}
         set status = ${to}, moderated_by = ${ctx.actor.userId}, moderated_at = ${now.toISOString()},
             reject_reason = ${to === 'rejected' ? input.reason!.trim() : null}, updated_at = now()
       where id = ${r.id}`);
    await writeAudit(tx, {
      actorType: 'user',
      actorId: ctx.actor.userId,
      ip: ctx.ip ?? null,
      action: `review.${input.decision}`,
      entityType: 'product_review',
      entityId: r.id,
      before: { status: r.status },
      after: { status: to, reason: input.reason ?? null },
    });
  });
}

/** Products the customer received and has not reviewed yet (account page prompt). */
export async function productsToReview(db: Database, userId: string, limit = 6) {
  const rows = (await db.execute(sql`
    select distinct on (p.id) p.id, p.slug, p.name, s.delivered_at
      from ${schema.orderItems} oi
      join ${schema.orders} o on o.id = oi.order_id
      join ${schema.skus} k on k.id = oi.sku_id
      join ${schema.products} p on p.id = k.product_id
      join ${schema.shipmentItems} si on si.order_item_id = oi.id
      join ${schema.shipments} s on s.id = si.shipment_id
     where o.user_id = ${userId} and s.status = 'delivered' and p.status = 'active'
       and not exists (select 1 from ${schema.productReviews} r where r.product_id = p.id and r.user_id = ${userId})
     order by p.id, s.delivered_at desc nulls last`)) as unknown as {
    id: string;
    slug: string;
    name: string;
    delivered_at: Date | string | null;
  }[];
  return rows
    .sort((a, b) => String(b.delivered_at ?? '').localeCompare(String(a.delivered_at ?? '')))
    .slice(0, limit)
    .map((r) => ({ productId: r.id, slug: r.slug, name: r.name }));
}
