import { randomUUID } from 'node:crypto';
import { type Database, schema, sql, type Tx, writeAudit } from '@gk/db';
import type { PaymentEvent, PaymentProvider } from '@gk/payments';
import { findCart, cartItems } from '../cart';
import { quoteShipments } from '../cart/view';
import { DomainError, invalid, notFound } from '../errors';
import { uuidArray } from '../sql';
import { type LedgerActor, stockChanged } from '../inventory/ledger';
import {
  expandKitLines,
  releaseReservations,
  reservationTtlMinutes,
  reserveStock,
} from '../inventory/reservations';
import { type CartQuote, quoteCart } from '../pricing/quote';
import { isBool, isNonNegativeInt, readSetting } from '../settings';
import { type AddressSnapshot, type CheckoutLine, placeOrder, type StoredPlan } from './order';
import { planCart } from './plan';
import { holdCredit, reholdCredit, releaseCreditHolds } from '../credits';
import { type PayerContact, payerContact } from './contact';

/**
 * Checkout (SPEC §8, PLAN §D.5): `open → payment_pending → paid | expired | failed`.
 * Starting a checkout prices the cart on the server, allocates it, reserves stock and the coupon
 * in one transaction, then opens a provider order for exactly that total. The order is created
 * once payment is verified (callback signature or webhook, whichever arrives first).
 */
export interface CheckoutDeps {
  db: Database;
  payments: PaymentProvider;
  /** CODE_PEPPER (pickup codes). */
  pepper: string;
}

/** prepaid (online), cod (cash on delivery), pay_at_store (cash or UPI at pickup, D-134). */
export type PaymentMode = 'prepaid' | 'cod' | 'pay_at_store';
/** Every order payment mode; `on_account` is only for institution bulk orders (D-180). */
export type OrderPaymentMode = PaymentMode | 'on_account';

export interface StartCheckoutInput {
  userId: string;
  /** Required when any line is delivered. */
  addressId?: string | null;
  paymentMode?: PaymentMode;
  /** Client-generated per attempt; retries return the same session. */
  idempotencyKey: string;
  /** Total the customer was shown; a different server total is refused with `price_changed`. */
  expectedTotalPaise?: number | null;
  /** Gift card or credit note code to pay part (or all) of an online payment (D-158). */
  creditCode?: string | null;
  now?: Date;
  ip?: string | null;
}

export interface CheckoutState {
  sessionId: string;
  status: (typeof schema.checkoutSessions.$inferSelect)['status'];
  totalPaise: number;
  /** Paid with a gift card or credit note; `totalPaise − creditPaise` is paid online. */
  creditPaise: number;
  expiresAt: string;
  paymentMode: PaymentMode;
  payment: { provider: string; keyId: string; providerOrderId: string; amountPaise: number } | null;
  orderId: string | null;
  orderNo: string | null;
}

type Session = typeof schema.checkoutSessions.$inferSelect;

/** What the payment provider collects: the total less any gift card / credit note (D-158). */
const payable = (s: Pick<Session, 'totalPaise' | 'creditPaise'>) => s.totalPaise - s.creditPaise;

async function stateOf(deps: CheckoutDeps, s: Session): Promise<CheckoutState> {
  const [order] = await deps.db
    .select({ id: schema.orders.id, no: schema.orders.orderNo })
    .from(schema.orders)
    .where(sql`${schema.orders.checkoutSessionId} = ${s.id}`);
  return {
    sessionId: s.id,
    status: s.status,
    totalPaise: s.totalPaise,
    creditPaise: s.creditPaise,
    expiresAt: s.expiresAt.toISOString(),
    paymentMode: s.paymentMode as PaymentMode,
    payment:
      s.providerOrderId && s.paymentMode === 'prepaid'
        ? {
            provider: deps.payments.name,
            keyId: deps.payments.publicKey,
            providerOrderId: s.providerOrderId,
            amountPaise: payable(s),
          }
        : null,
    orderId: order?.id ?? null,
    orderNo: order?.no ?? null,
  };
}

/** Name, phone and email for the payment form of a checkout session (see `payerContact`). */
export async function checkoutContact(
  db: Database,
  userId: string,
  sessionId: string,
): Promise<PayerContact> {
  const [s] = (await db.execute(sql`
    select address_snapshot->>'phone' as phone from ${schema.checkoutSessions}
     where id = ${sessionId} and user_id = ${userId}`)) as unknown as { phone: string | null }[];
  return payerContact(db, userId, s?.phone);
}

export async function getCheckout(
  deps: CheckoutDeps,
  userId: string,
  sessionId: string,
): Promise<CheckoutState> {
  const [s] = await deps.db
    .select()
    .from(schema.checkoutSessions)
    .where(
      sql`${schema.checkoutSessions.id} = ${sessionId} and ${schema.checkoutSessions.userId} = ${userId}`,
    );
  if (!s) throw notFound('checkout');
  return stateOf(deps, s);
}

const cartChanged = (details: unknown, message = 'your cart changed; please review it') =>
  new DomainError('cart_changed', message, 409, details);

export async function startCheckout(
  deps: CheckoutDeps,
  input: StartCheckoutInput,
): Promise<CheckoutState> {
  const { db } = deps;
  const now = input.now ?? new Date();
  const key = input.idempotencyKey.trim();
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(key)) throw invalid('invalid idempotency key');
  const [existing] = await db
    .select()
    .from(schema.checkoutSessions)
    .where(sql`${schema.checkoutSessions.idempotencyKey} = ${key}`);
  if (existing) {
    if (existing.userId !== input.userId) throw invalid('invalid idempotency key');
    return stateOf(deps, existing);
  }

  const cart = await findCart(db, { userId: input.userId });
  const items = cart ? await cartItems(db, cart.id) : [];
  if (!cart || !items.length) throw invalid('your cart is empty');
  // D-204: a kit-only item cannot be bought on its own (it may have been switched after it was added).
  const [alone] = (await db.execute(sql`
    select s.id from ${schema.skus} s join ${schema.products} p on p.id = s.product_id
    where s.id = any(${uuidArray(items.map((i) => i.skuId))}) and p.kit_only and p.type = 'standard'
    limit 1`)) as unknown as { id: string }[];
  if (alone)
    throw new DomainError('kit_only', 'this item is sold only as part of a kit', 422, {
      skuId: alone.id,
    });
  const paymentMode = input.paymentMode ?? 'prepaid';

  // Address: delivery lines need one of the customer's own addresses.
  const needsAddress = items.some((i) => i.fulfilment === 'delivery');
  let address: AddressSnapshot | null = null;
  if (needsAddress) {
    if (!input.addressId)
      throw new DomainError('address_required', 'choose a delivery address', 422);
    const [a] = await db
      .select()
      .from(schema.addresses)
      .where(
        sql`${schema.addresses.id} = ${input.addressId} and ${schema.addresses.userId} = ${input.userId}`,
      );
    if (!a) throw notFound('address');
    address = {
      name: a.name,
      phone: a.phone,
      line1: a.line1,
      line2: a.line2,
      landmark: a.landmark,
      city: a.city,
      state: a.state,
      pincode: a.pincode,
      lat: a.lat,
      lng: a.lng,
    };
  }
  const pincode = address?.pincode ?? cart.pincode;
  if (!pincode) throw new DomainError('location_required', 'choose your location first', 422);

  const planned = await planCart(db, items, {
    pincode,
    shipTogether: cart.shipTogether,
    now,
    unitValue: () => 1,
  });
  if (!planned.known) throw cartChanged({ pincode }, 'we do not deliver to this pincode yet');
  const inactive = planned.plan.parts.length === 0 && items.length > 0;
  if (planned.plan.problems.length || inactive)
    throw cartChanged({ problems: planned.plan.problems });

  const byItem = new Map(items.map((i) => [i.id, i]));
  const lines: CheckoutLine[] = planned.plan.parts.map((p, n) => ({
    lineId: `${p.lineId}#${n}`,
    cartItemId: p.lineId,
    skuId: p.skuId,
    quantity: p.quantity,
    shipmentKey: p.shipmentKey,
    sourceLocationId: p.sourceLocationId,
    deselectedComponentIds: byItem.get(p.lineId)!.deselectedComponentIds,
    personalisation: byItem.get(p.lineId)!.personalisation ?? null,
    ...(p.backorder ? { backorder: true } : {}),
  }));
  const plan: StoredPlan = {
    ...planned.plan,
    lines,
    pincode,
    deliveryState: address?.state ?? planned.state,
  };
  const sessionId = randomUUID();
  const ttl = await reservationTtlMinutes(db);
  const expiresAt = new Date(now.getTime() + ttl * 60_000);
  const actor: LedgerActor = { actorType: 'user', actorId: input.userId };

  let session: Session;
  let reservedSkus: string[];
  try {
    ({ session, reservedSkus } = await db.transaction(async (tx) => {
      if (cart.couponCode) {
        // Serialises redemptions of one coupon so usage limits hold (PLAN §D.5).
        await tx.execute(
          sql`select id from ${schema.coupons} where code = ${cart.couponCode} for update`,
        );
      }
      const quote = await quoteCart(tx, {
        lines: lines.map((l) => ({
          lineId: l.lineId,
          skuId: l.skuId,
          quantity: l.quantity,
          deselectedComponentIds: l.deselectedComponentIds,
          shipmentKey: l.shipmentKey,
        })),
        couponCode: cart.couponCode,
        userId: input.userId,
        shipments: quoteShipments(plan, plan.deliveryState),
        now,
      });
      if (quote.couponProblem)
        throw new DomainError(
          'coupon_invalid',
          'the coupon cannot be applied',
          422,
          quote.couponProblem,
        );
      const total = quote.totals.totalPaise;
      if (input.expectedTotalPaise != null && input.expectedTotalPaise !== total)
        throw new DomainError('price_changed', 'the total changed; please review it', 409, {
          totalPaise: total,
        });
      const creditCode = input.creditCode?.trim() || null;
      if (paymentMode !== 'prepaid' && lines.some((l) => l.backorder))
        throw invalid('back-ordered items must be paid online');
      if (creditCode && paymentMode !== 'prepaid')
        throw invalid('a gift card or credit note can be used only when paying online');
      if (paymentMode === 'cod') await assertCod(tx, quote, plan);
      else if (paymentMode === 'pay_at_store') await assertPayAtStore(tx, quote, plan);
      else if (!creditCode && total > 0 && total < 100)
        throw invalid('order total is below the payment minimum');

      const [row] = await tx
        .insert(schema.checkoutSessions)
        .values({
          id: sessionId,
          cartId: cart.id,
          userId: input.userId,
          status: 'open',
          pricingSnapshot: quote,
          allocationPlan: plan,
          addressSnapshot: address,
          totalPaise: total,
          paymentMode,
          expiresAt,
          idempotencyKey: key,
        })
        .returning();
      let session = row!;
      if (creditCode) {
        const held = await holdCredit(tx, deps.pepper, {
          code: creditCode,
          userId: input.userId,
          sessionId,
          quote,
          now,
        });
        const [updated] = await tx
          .update(schema.checkoutSessions)
          .set({ creditId: held.creditId, creditPaise: held.creditPaise })
          .where(sql`${schema.checkoutSessions.id} = ${sessionId}`)
          .returning();
        session = updated!;
      }
      const stock = await expandKitLines(
        tx,
        lines
          .filter((l) => !l.backorder)
          .map((l) => ({
            skuId: l.skuId,
            locationId: l.sourceLocationId,
            quantity: l.quantity,
            deselectedComponentSkuIds: l.deselectedComponentIds,
          })),
      );
      const reserved = await reserveStock(tx, {
        checkoutSessionId: sessionId,
        lines: stock,
        expiresAt,
        actor,
      });
      if (quote.coupon) {
        await tx.insert(schema.couponRedemptions).values({
          couponId: quote.coupon.couponId,
          userId: input.userId,
          checkoutSessionId: sessionId,
          discountPaise: quote.coupon.discountPaise + quote.coupon.shippingDiscountPaise,
          status: 'reserved',
        });
      }
      await writeAudit(tx, {
        actorType: 'user',
        actorId: input.userId,
        action: 'checkout.start',
        entityType: 'checkout_session',
        entityId: sessionId,
        after: {
          totalPaise: total,
          paymentMode,
          shipments: plan.shipments.length,
          coupon: quote.couponCode,
          creditPaise: session.creditPaise,
        },
        ip: input.ip ?? null,
      });
      return { session, reservedSkus: reserved.skuIds };
    }));
  } catch (e) {
    if (e instanceof DomainError && e.code === 'insufficient_stock')
      throw cartChanged(e.details, 'some items just went out of stock; please review your cart');
    if (isUniqueViolation(e)) {
      const [again] = await db
        .select()
        .from(schema.checkoutSessions)
        .where(sql`${schema.checkoutSessions.idempotencyKey} = ${key}`);
      if (again && again.userId === input.userId) return stateOf(deps, again);
    }
    throw e;
  }
  stockChanged(reservedSkus);

  // Nothing to collect online: place the order now.
  if (paymentMode !== 'prepaid' || payable(session) === 0) {
    const placed = await db.transaction(async (tx) => {
      const s = await lockSession(tx, sql`${schema.checkoutSessions.id} = ${session.id}`);
      const order = await placeOrder(tx, s!, { pepper: deps.pepper, actor, now });
      await setStatus(tx, s!.id, 'paid');
      return order;
    });
    stockChanged(placed.skuIds);
    return getCheckout(deps, input.userId, session.id);
  }

  try {
    const order = await deps.payments.createOrder({
      amountPaise: payable(session),
      receipt: session.id.replace(/-/g, '').slice(0, 40),
      notes: { checkoutSessionId: session.id },
    });
    await db.transaction(async (tx) => {
      await tx
        .update(schema.checkoutSessions)
        .set({ providerOrderId: order.id, status: 'payment_pending', updatedAt: sql`now()` })
        .where(sql`${schema.checkoutSessions.id} = ${session.id}`);
      await tx.insert(schema.payments).values({
        checkoutSessionId: session.id,
        provider: deps.payments.name,
        providerOrderId: order.id,
        status: 'created',
        amountPaise: payable(session),
      });
    });
  } catch (e) {
    await abandon(db, session.id, actor, 'payment provider unavailable');
    throw new DomainError(
      'payment_unavailable',
      'payments are unavailable; please try again',
      502,
      {
        cause: e instanceof Error ? e.message : String(e),
      },
    );
  }
  return getCheckout(deps, input.userId, session.id);
}

/** COD is collected by the delivery partner, so the order must have a delivery (D-063). */
async function assertCod(tx: Tx, quote: CartQuote, plan: StoredPlan) {
  if (plan.shipments.every((s) => s.mode === 'pickup'))
    throw new DomainError('cod_unavailable', 'cash on delivery needs a delivery shipment', 422);
  const enabled = await readSetting(tx, 'cod_enabled', false, isBool);
  if (!enabled) throw new DomainError('cod_unavailable', 'cash on delivery is not available', 422);
  const max = await readSetting(tx, 'cod_max_order_paise', 300000, isNonNegativeInt);
  if (quote.totals.totalPaise > max)
    throw new DomainError(
      'cod_unavailable',
      'this order is above the cash-on-delivery limit',
      422,
      {
        maxPaise: max,
      },
    );
}

/** Pay at the store when collecting (D-134): admin switch, pickup-only orders, an amount cap. */
async function assertPayAtStore(tx: Tx, quote: CartQuote, plan: StoredPlan) {
  const enabled = await readSetting(tx, 'pay_at_store_enabled', false, isBool);
  if (!enabled)
    throw new DomainError('pay_at_store_unavailable', 'paying at the store is not available', 422);
  if (!plan.shipments.length || plan.shipments.some((s) => s.mode !== 'pickup'))
    throw new DomainError(
      'pay_at_store_unavailable',
      'paying at the store needs every item to be collected from a store',
      422,
    );
  const max = await readSetting(tx, 'pay_at_store_max_paise', 500000, isNonNegativeInt);
  if (quote.totals.totalPaise > max)
    throw new DomainError(
      'pay_at_store_unavailable',
      'this order is above the pay-at-store limit',
      422,
      { maxPaise: max },
    );
}

const isUniqueViolation = (e: unknown) =>
  typeof e === 'object' && e !== null && 'code' in e && (e as { code?: string }).code === '23505';

async function lockSession(tx: Tx, where: ReturnType<typeof sql>): Promise<Session | null> {
  const [s] = await tx.select().from(schema.checkoutSessions).where(where).for('update');
  return s ?? null;
}

async function setStatus(tx: Tx, id: string, status: Session['status']) {
  await tx
    .update(schema.checkoutSessions)
    .set({ status, updatedAt: sql`now()` })
    .where(sql`${schema.checkoutSessions.id} = ${id}`);
}

/** Release stock + coupon and mark the session failed. Idempotent. */
async function abandon(db: Database, sessionId: string, actor: LedgerActor, reason: string) {
  const skus = await db.transaction(async (tx) => {
    const s = await lockSession(tx, sql`${schema.checkoutSessions.id} = ${sessionId}`);
    if (!s || s.status === 'paid') return [];
    const released = await releaseReservations(tx, sessionId, actor);
    await releaseCreditHolds(tx, [sessionId]);
    await tx
      .update(schema.couponRedemptions)
      .set({ status: 'released', updatedAt: sql`now()` })
      .where(
        sql`${schema.couponRedemptions.checkoutSessionId} = ${sessionId} and ${schema.couponRedemptions.status} = 'reserved'`,
      );
    if (s.status === 'open' || s.status === 'payment_pending')
      await setStatus(tx, sessionId, 'failed');
    await writeAudit(tx, {
      actorType: actor.actorType,
      actorId: actor.actorId ?? null,
      action: 'checkout.abandon',
      entityType: 'checkout_session',
      entityId: sessionId,
      before: { status: s.status },
      after: { status: 'failed', reason },
    });
    return released.skuIds;
  });
  stockChanged(skus);
}

/** The customer gave up (closed the payment window, went back to the cart). */
export async function cancelCheckout(deps: CheckoutDeps, userId: string, sessionId: string) {
  const [s] = await deps.db
    .select({ id: schema.checkoutSessions.id, userId: schema.checkoutSessions.userId })
    .from(schema.checkoutSessions)
    .where(sql`${schema.checkoutSessions.id} = ${sessionId}`);
  if (!s || s.userId !== userId) throw notFound('checkout');
  await abandon(
    deps.db,
    sessionId,
    { actorType: 'user', actorId: userId },
    'cancelled by customer',
  );
}

export interface PaymentResult {
  outcome: 'placed' | 'already_paid' | 'refunded';
  sessionId: string;
  orderId: string | null;
  orderNo: string | null;
}

/**
 * A verified successful payment (checkout callback or webhook). Exactly-once: the session row is
 * locked and `paid` is terminal. If the hold had lapsed, the plan is reserved again; if that
 * fails (or the amount is wrong) the payment is refunded in full (DECISIONS D-056).
 */
export async function completePayment(
  deps: CheckoutDeps,
  p: {
    providerOrderId: string;
    providerPaymentId: string;
    amountPaise?: number | null;
    method?: string | null;
    captured?: boolean;
    raw?: unknown;
    actor: LedgerActor;
    now?: Date;
  },
): Promise<PaymentResult> {
  const now = p.now ?? new Date();
  const result = await deps.db.transaction(async (tx) => {
    const s = await lockSession(
      tx,
      sql`${schema.checkoutSessions.providerOrderId} = ${p.providerOrderId}`,
    );
    if (!s) throw notFound('checkout');
    await recordPayment(tx, s, p, p.captured ? 'captured' : 'authorized', now, deps.payments.name);
    if (s.status === 'paid') {
      const [o] = await tx
        .select({ id: schema.orders.id, no: schema.orders.orderNo })
        .from(schema.orders)
        .where(sql`${schema.orders.checkoutSessionId} = ${s.id}`);
      return {
        outcome: 'already_paid' as const,
        session: s,
        order: o ?? null,
        skus: [],
        refund: null,
      };
    }
    const refund = (reason: string) => ({
      outcome: 'refunded' as const,
      session: s,
      order: null,
      skus: [] as string[],
      refund: reason,
    });
    if (p.amountPaise != null && p.amountPaise !== payable(s)) {
      await releaseReservations(tx, s.id, p.actor);
      await releaseCreditHolds(tx, [s.id]);
      await setStatus(tx, s.id, 'failed');
      return refund(`amount ${p.amountPaise} ≠ ${payable(s)}`);
    }
    if (s.status === 'expired' || s.status === 'failed') {
      // The hold lapsed before the money arrived: try to hold the same stock again.
      const ok = await reReserve(tx, s, p.actor, now);
      if (!ok) {
        await setStatus(tx, s.id, 'failed');
        return refund('stock no longer available');
      }
    }
    const placed = await placeOrder(tx, s, {
      pepper: deps.pepper,
      actor: p.actor,
      now,
      paymentId: p.providerPaymentId,
    });
    await setStatus(tx, s.id, 'paid');
    return {
      outcome: 'placed' as const,
      session: s,
      order: { id: placed.orderId, no: placed.orderNo },
      skus: placed.skuIds,
      refund: null,
    };
  });
  stockChanged(result.skus);

  if (result.refund) {
    await refundOrphan(deps, result.session, p.providerPaymentId, result.refund);
  }
  return {
    outcome: result.outcome,
    sessionId: result.session.id,
    orderId: result.order?.id ?? null,
    orderNo: result.order?.no ?? null,
  };
}

async function recordPayment(
  tx: Tx,
  s: Session,
  p: {
    providerOrderId: string;
    providerPaymentId: string;
    amountPaise?: number | null;
    method?: string | null;
    raw?: unknown;
  },
  status: 'authorized' | 'captured',
  now: Date,
  provider: string,
) {
  const values = {
    status,
    method: p.method ?? null,
    capturedAt: status === 'captured' ? now : null,
    raw: (p.raw ?? null) as never,
    updatedAt: sql`now()`,
  };
  // Upgrade a known payment (authorized → captured), never downgrade.
  const known = await tx
    .update(schema.payments)
    .set({
      ...values,
      status:
        sql`case when ${schema.payments.status} = 'captured' then 'captured'::payment_status else ${status}::payment_status end` as never,
    })
    .where(sql`${schema.payments.providerPaymentId} = ${p.providerPaymentId}`)
    .returning({ id: schema.payments.id });
  if (known.length) return;
  const claimed = await tx
    .update(schema.payments)
    .set({ ...values, providerPaymentId: p.providerPaymentId })
    .where(
      sql`${schema.payments.checkoutSessionId} = ${s.id} and ${schema.payments.providerPaymentId} is null`,
    )
    .returning({ id: schema.payments.id });
  if (claimed.length) return;
  await tx.insert(schema.payments).values({
    checkoutSessionId: s.id,
    provider,
    providerOrderId: p.providerOrderId,
    providerPaymentId: p.providerPaymentId,
    amountPaise: p.amountPaise ?? payable(s),
    ...values,
  });
}

async function reReserve(tx: Tx, s: Session, actor: LedgerActor, now: Date): Promise<boolean> {
  const plan = s.allocationPlan as StoredPlan;
  try {
    return await tx.transaction(async (sp) => {
      const stock = await expandKitLines(
        sp,
        plan.lines
          .filter((l) => !l.backorder)
          .map((l) => ({
            skuId: l.skuId,
            locationId: l.sourceLocationId,
            quantity: l.quantity,
            deselectedComponentSkuIds: l.deselectedComponentIds,
          })),
      );
      await sp
        .update(schema.stockReservations)
        .set({ status: 'released', updatedAt: sql`now()` })
        .where(
          sql`${schema.stockReservations.checkoutSessionId} = ${s.id} and ${schema.stockReservations.status} = 'active'`,
        );
      await reserveStock(sp, {
        checkoutSessionId: s.id,
        lines: stock,
        expiresAt: new Date(now.getTime() + 15 * 60_000),
        actor,
      });
      await sp
        .update(schema.couponRedemptions)
        .set({ status: 'reserved', updatedAt: sql`now()` })
        .where(sql`${schema.couponRedemptions.checkoutSessionId} = ${s.id}`);
      if (!(await reholdCredit(sp, s, now))) throw new DomainError('insufficient_stock', 'credit');
      return true;
    });
  } catch (e) {
    if (e instanceof DomainError && e.code === 'insufficient_stock') return false;
    throw e;
  }
}

async function refundOrphan(deps: CheckoutDeps, s: Session, paymentId: string, reason: string) {
  let status: 'refunded' | 'captured' = 'refunded';
  let note = reason;
  try {
    await deps.payments.refund({
      paymentId,
      amountPaise: payable(s),
      idempotencyKey: `orphan-${paymentId}`.slice(0, 40),
      notes: { checkoutSessionId: s.id, reason },
    });
  } catch (e) {
    // Leave it captured; the admin payments view lists captured payments without an order.
    status = 'captured';
    note = `${reason}; refund failed: ${e instanceof Error ? e.message : String(e)}`;
  }
  await deps.db.transaction(async (tx) => {
    await tx
      .update(schema.payments)
      .set({ status, updatedAt: sql`now()` })
      .where(sql`${schema.payments.providerPaymentId} = ${paymentId}`);
    await releaseCreditHolds(tx, [s.id]);
    await tx
      .update(schema.couponRedemptions)
      .set({ status: 'released', updatedAt: sql`now()` })
      .where(
        sql`${schema.couponRedemptions.checkoutSessionId} = ${s.id} and ${schema.couponRedemptions.status} <> 'confirmed'`,
      );
    await writeAudit(tx, {
      actorType: 'system',
      action: status === 'refunded' ? 'payment.refund_orphan' : 'payment.refund_orphan_failed',
      entityType: 'checkout_session',
      entityId: s.id,
      after: { paymentId, amountPaise: payable(s), note },
    });
  });
}

/** A failed attempt. The session stays payable (the customer may retry) until it expires. */
export async function recordPaymentFailure(
  deps: CheckoutDeps,
  p: {
    providerOrderId: string;
    providerPaymentId: string | null;
    reason: string | null;
    raw?: unknown;
  },
) {
  const [s] = await deps.db
    .select()
    .from(schema.checkoutSessions)
    .where(sql`${schema.checkoutSessions.providerOrderId} = ${p.providerOrderId}`);
  if (!s || !p.providerPaymentId) return;
  await deps.db
    .insert(schema.payments)
    .values({
      checkoutSessionId: s.id,
      provider: deps.payments.name,
      providerOrderId: p.providerOrderId,
      providerPaymentId: p.providerPaymentId,
      status: 'failed',
      amountPaise: payable(s),
      raw: { reason: p.reason, event: p.raw ?? null } as never,
    })
    .onConflictDoNothing();
}

/**
 * Payment webhook: verify the signature, dedupe on (source, event id), then apply. Returns
 * whether the event was new. Invalid signatures are recorded and rejected.
 */
export async function handlePaymentWebhook(
  deps: CheckoutDeps,
  req: { rawBody: string; signature: string | null; eventIdHeader: string | null },
): Promise<{
  status: 'processed' | 'duplicate' | 'ignored' | 'invalid_signature';
  event?: PaymentEvent;
}> {
  const source = deps.payments.name;
  const valid = deps.payments.verifyWebhook(req.rawBody, req.signature);
  let event: PaymentEvent;
  try {
    event = deps.payments.parseWebhook(req.rawBody, req.eventIdHeader);
  } catch {
    return { status: 'invalid_signature' };
  }
  if (!valid) return { status: 'invalid_signature', event };
  const inserted = await deps.db
    .insert(schema.webhookEvents)
    .values({ source, eventId: event.eventId, signatureValid: true, payload: event.raw as never })
    .onConflictDoNothing()
    .returning({ id: schema.webhookEvents.id, processedAt: schema.webhookEvents.processedAt });
  let id = inserted[0]?.id;
  if (!id) {
    const [prev] = await deps.db
      .select({ id: schema.webhookEvents.id, processedAt: schema.webhookEvents.processedAt })
      .from(schema.webhookEvents)
      .where(
        sql`${schema.webhookEvents.source} = ${source} and ${schema.webhookEvents.eventId} = ${event.eventId}`,
      );
    if (prev?.processedAt) return { status: 'duplicate', event };
    id = prev?.id; // seen but not processed (an earlier attempt failed): try again
  }
  let status: 'processed' | 'ignored' = 'ignored';
  try {
    const actor: LedgerActor = { actorType: 'provider_webhook' };
    const links = await import('../fulfilment/payment-links');
    if (
      (event.type === 'payment.captured' || event.type === 'order.paid') &&
      event.providerOrderId &&
      event.providerPaymentId &&
      (await links.isPaymentLinkOrder(deps.db, event.providerOrderId))
    ) {
      // A payment link (D-156), not a checkout session.
      await links.completeLinkPayment(deps, {
        providerOrderId: event.providerOrderId,
        providerPaymentId: event.providerPaymentId,
        amountPaise: event.amountPaise,
        method: event.method,
        raw: event.raw,
      });
      status = 'processed';
    } else if (
      (event.type === 'payment.captured' ||
        event.type === 'payment.authorized' ||
        event.type === 'order.paid') &&
      event.providerOrderId &&
      event.providerPaymentId
    ) {
      await completePayment(deps, {
        providerOrderId: event.providerOrderId,
        providerPaymentId: event.providerPaymentId,
        amountPaise: event.amountPaise,
        method: event.method,
        captured: event.type !== 'payment.authorized',
        raw: event.raw,
        actor,
      });
      status = 'processed';
    } else if (event.type === 'payment.failed' && event.providerOrderId) {
      await recordPaymentFailure(deps, {
        providerOrderId: event.providerOrderId,
        providerPaymentId: event.providerPaymentId,
        reason: event.errorReason,
        raw: event.raw,
      });
      status = 'processed';
    }
    await deps.db
      .update(schema.webhookEvents)
      .set({ processedAt: sql`now()`, error: null })
      .where(sql`${schema.webhookEvents.id} = ${id!}`);
  } catch (e) {
    await deps.db
      .update(schema.webhookEvents)
      .set({ error: e instanceof Error ? e.message : String(e) })
      .where(sql`${schema.webhookEvents.id} = ${id!}`);
    // Unknown orders (another environment's webhook) are not worth a retry storm.
    if (e instanceof DomainError && e.code === 'not_found') return { status: 'ignored', event };
    throw e;
  }
  return { status, event };
}

/** Verified browser callback after the provider's checkout (Razorpay handler / redirect). */
export async function verifyCheckoutCallback(
  deps: CheckoutDeps,
  userId: string,
  cb: { sessionId: string; providerOrderId: string; providerPaymentId: string; signature: string },
): Promise<PaymentResult> {
  const [s] = await deps.db
    .select()
    .from(schema.checkoutSessions)
    .where(sql`${schema.checkoutSessions.id} = ${cb.sessionId}`);
  if (!s || s.userId !== userId || s.providerOrderId !== cb.providerOrderId)
    throw notFound('checkout');
  const ok = deps.payments.verifyCheckout({
    orderId: cb.providerOrderId,
    paymentId: cb.providerPaymentId,
    signature: cb.signature,
  });
  if (!ok) throw new DomainError('payment_unverified', 'we could not verify this payment', 400);
  return completePayment(deps, {
    providerOrderId: cb.providerOrderId,
    providerPaymentId: cb.providerPaymentId,
    actor: { actorType: 'user', actorId: userId },
  });
}

/** Sessions of a user that hold stock right now (for "resume payment"). */
export async function openCheckouts(db: Database, userId: string) {
  return db
    .select({ id: schema.checkoutSessions.id, status: schema.checkoutSessions.status })
    .from(schema.checkoutSessions)
    .where(
      sql`${schema.checkoutSessions.userId} = ${userId} and ${schema.checkoutSessions.status} in ('open','payment_pending') and ${schema.checkoutSessions.expiresAt} > now()`,
    );
}
