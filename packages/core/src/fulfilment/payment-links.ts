import { randomBytes } from 'node:crypto';
import { type Database, schema, sql, writeAudit } from '@gk/db';
import type { PaymentProvider } from '@gk/payments';
import { decryptCode, encryptCode, hashCode } from '../checkout/codes';
import { payerContact } from '../checkout/contact';
import { DomainError, forbidden, invalid, notFound } from '../errors';
import { enqueueNotices } from '../notifications/enqueue';
import { type FulfilmentActor, type FulfilmentDeps, fulfilmentTx, rolesFor } from './context';
import { shipmentDue } from './store';
import { lockShipment } from './transition';

/**
 * Payment links (D-156). A pay-at-store pickup can be paid online before collection: staff (or
 * the customer) make a link for exactly what the shipment owes, anyone holding it can pay with
 * the shop's payment provider, and the desk then has nothing to collect. One open link per
 * shipment: a new one cancels the old. Tokens are random (144 bits), looked up by HMAC hash and
 * kept AES-encrypted so they can be shown or sent again; they never sit in a notice payload.
 */
const PURPOSE = 'paylink';
const TTL_DAYS = 7;
const TERMINAL = new Set(['delivered', 'cancelled', 'expired', 'rto_delivered']);

export interface PaymentLinkCreated {
  id: string;
  token: string;
  path: string;
  amountPaise: number;
  expiresAt: string;
}

export const paymentLinkPath = (token: string) => `/pay/${token}`;

export async function createPaymentLink(
  deps: FulfilmentDeps,
  actor: FulfilmentActor & { kind: 'user' },
  input: { shipmentId: string; send?: boolean; now?: Date },
): Promise<PaymentLinkCreated> {
  return fulfilmentTx(
    deps,
    actor,
    async (fx) => {
      const { shipment, order } = await lockShipment(fx, input.shipmentId);
      const roles = rolesFor(actor, shipment, order.userId);
      if (!roles.has('staff') && !roles.has('admin') && !roles.has('customer'))
        throw forbidden('you cannot make a payment link for this order');
      if (order.paymentMode !== 'pay_at_store')
        throw invalid('only pay-at-store orders take a payment link');
      if (TERMINAL.has(shipment.status)) throw invalid('this part of the order is closed');
      const [due] = (await fx.tx.execute(
        sql`select ${shipmentDue(sql`${shipment.id}::uuid`)} as n`,
      )) as unknown as { n: number }[];
      const amountPaise = Number(due?.n ?? 0);
      if (amountPaise <= 0) throw invalid('nothing is due on this part of the order');

      await fx.tx.execute(sql`
        update ${schema.paymentLinks} set status = 'cancelled', updated_at = now()
         where shipment_id = ${shipment.id} and status = 'open'`);
      const token = randomBytes(18).toString('base64url');
      const expiresAt = new Date(fx.now.getTime() + TTL_DAYS * 86_400_000);
      const [row] = await fx.tx
        .insert(schema.paymentLinks)
        .values({
          orderId: order.id,
          shipmentId: shipment.id,
          tokenHash: hashCode(deps.pepper, PURPOSE, token),
          tokenCipher: encryptCode(deps.pepper, token),
          amountPaise,
          expiresAt,
          createdBy: actor.user.userId,
        })
        .returning({ id: schema.paymentLinks.id });
      await fx.audit({
        action: 'payment_link.create',
        entityType: 'order',
        entityId: order.id,
        after: {
          shipmentNo: shipment.shipmentNo,
          amountPaise,
          linkId: row!.id,
          sent: !!input.send,
        },
      });
      if (input.send)
        await enqueueNotices(fx.tx, [
          {
            userId: order.userId,
            templateKey: 'payment.link',
            payload: {
              orderNo: order.orderNo,
              shipmentId: shipment.id,
              shipmentNo: shipment.shipmentNo,
              amountPaise,
              paymentLinkId: row!.id,
            },
            phone: (order.addressSnapshot as { phone?: string } | null)?.phone,
          },
        ]);
      return {
        id: row!.id,
        token,
        path: paymentLinkPath(token),
        amountPaise,
        expiresAt: expiresAt.toISOString(),
      };
    },
    { now: input.now },
  );
}

/** The open link of a shipment, re-shown to staff or the customer (null when none). */
export async function openPaymentLink(
  db: Database,
  pepper: string,
  shipmentId: string,
  now = new Date(),
): Promise<PaymentLinkCreated | null> {
  const [row] = await db
    .select()
    .from(schema.paymentLinks)
    .where(
      sql`${schema.paymentLinks.shipmentId} = ${shipmentId} and ${schema.paymentLinks.status} = 'open' and ${schema.paymentLinks.expiresAt} > ${now.toISOString()}::timestamptz`,
    )
    .orderBy(sql`${schema.paymentLinks.createdAt} desc`)
    .limit(1);
  const token = row ? decryptCode(pepper, row.tokenCipher) : null;
  if (!row || !token) return null;
  return {
    id: row.id,
    token,
    path: paymentLinkPath(token),
    amountPaise: row.amountPaise,
    expiresAt: row.expiresAt.toISOString(),
  };
}

/** The link's token for a notice at send time (null once it is no longer open). */
export async function paymentLinkTokenForNotice(
  db: Database,
  pepper: string,
  id: string,
): Promise<string | null> {
  const [row] = await db
    .select({ cipher: schema.paymentLinks.tokenCipher, status: schema.paymentLinks.status })
    .from(schema.paymentLinks)
    .where(sql`${schema.paymentLinks.id} = ${id}`);
  return row?.status === 'open' ? decryptCode(pepper, row.cipher) : null;
}

export interface PaymentLinkView {
  status: 'open' | 'paid' | 'cancelled' | 'expired';
  amountPaise: number;
  orderNo: string;
  shipmentNo: string;
  storeName: string;
  expiresAt: string;
  items: { name: string; quantity: number }[];
}

async function linkByToken(db: Database, pepper: string, token: string) {
  if (!/^[A-Za-z0-9_-]{20,40}$/.test(token)) return null;
  const [row] = await db
    .select()
    .from(schema.paymentLinks)
    .where(sql`${schema.paymentLinks.tokenHash} = ${hashCode(pepper, PURPOSE, token)}`);
  return row ?? null;
}

/** What the public pay page shows: order, store, items and amount (no customer details). */
/**
 * The phone the payment form should be pre-filled with for a link, so Razorpay does not ask
 * for it again. Only the phone: the page is opened with the link token alone, so we do not
 * put the shopper's name or email in it.
 */
export async function paymentLinkPhone(
  db: Database,
  pepper: string,
  token: string,
): Promise<string | null> {
  const link = await linkByToken(db, pepper, token);
  if (!link) return null;
  const [o] = (await db.execute(sql`
    select user_id, address_snapshot->>'phone' as phone from ${schema.orders}
     where id = ${link.orderId}`)) as unknown as { user_id: string; phone: string | null }[];
  return o ? (await payerContact(db, o.user_id, o.phone)).phone : null;
}

export async function paymentLinkView(
  db: Database,
  pepper: string,
  token: string,
  now = new Date(),
): Promise<PaymentLinkView | null> {
  const link = await linkByToken(db, pepper, token);
  if (!link) return null;
  const rows = (await db.execute(sql`
    select o.order_no, s.shipment_no, l.name as store_name, oi.product_name, oi.quantity
      from ${schema.shipments} s
      join ${schema.orders} o on o.id = s.order_id
      join ${schema.locations} l on l.id = s.location_id
      join (select distinct order_item_id from ${schema.shipmentItems} where shipment_id = ${link.shipmentId}) si on true
      join ${schema.orderItems} oi on oi.id = si.order_item_id
     where s.id = ${link.shipmentId}
     order by oi.product_name`)) as unknown as {
    order_no: string;
    shipment_no: string;
    store_name: string;
    product_name: string;
    quantity: number;
  }[];
  const first = rows[0];
  if (!first) return null;
  const expired = link.status === 'open' && link.expiresAt <= now;
  return {
    status: expired ? 'expired' : (link.status as PaymentLinkView['status']),
    amountPaise: link.amountPaise,
    orderNo: first.order_no,
    shipmentNo: first.shipment_no,
    storeName: first.store_name,
    expiresAt: link.expiresAt.toISOString(),
    items: rows.map((r) => ({ name: r.product_name, quantity: Number(r.quantity) })),
  };
}

export interface LinkCheckoutDeps {
  db: Database;
  payments: PaymentProvider;
  pepper: string;
}

/**
 * Open the provider checkout for a link: checks it is still open and the amount still due,
 * then creates (once) the provider order.
 */
export async function startLinkPayment(
  deps: LinkCheckoutDeps,
  token: string,
  now = new Date(),
): Promise<{ providerOrderId: string; keyId: string; amountPaise: number; orderNo: string }> {
  const link = await linkByToken(deps.db, deps.pepper, token);
  if (!link) throw notFound('payment link');
  const state = await deps.db.transaction(async (tx) => {
    const [l] = (await tx.execute(sql`
      select l.*, o.order_no, s.shipment_no, s.status as shipment_status,
             ${shipmentDue(sql`l.shipment_id`)} as due
        from ${schema.paymentLinks} l
        join ${schema.orders} o on o.id = l.order_id
        join ${schema.shipments} s on s.id = l.shipment_id
       where l.id = ${link.id} for update of l`)) as unknown as {
      id: string;
      status: string;
      expires_at: Date | string;
      amount_paise: number;
      provider_order_id: string | null;
      provider: string | null;
      order_no: string;
      shipment_no: string;
      shipment_status: string;
      due: number;
    }[];
    if (!l || l.status !== 'open' || new Date(l.expires_at) <= now)
      throw new DomainError('link_closed', 'this payment link is no longer open', 409);
    if (TERMINAL.has(l.shipment_status) || Number(l.due) !== Number(l.amount_paise)) {
      await tx.execute(sql`
        update ${schema.paymentLinks} set status = 'cancelled', updated_at = now() where id = ${l.id}`);
      throw new DomainError('link_closed', 'this payment link is no longer open', 409);
    }
    return l;
  });
  let providerOrderId = state.provider === deps.payments.name ? state.provider_order_id : null;
  if (!providerOrderId) {
    const order = await deps.payments.createOrder({
      amountPaise: Number(state.amount_paise),
      receipt: `pl-${state.id}`.slice(0, 40),
      notes: { orderNo: state.order_no, shipmentNo: state.shipment_no, paymentLinkId: state.id },
    });
    providerOrderId = order.id;
    await deps.db
      .update(schema.paymentLinks)
      .set({ provider: deps.payments.name, providerOrderId, updatedAt: sql`now()` })
      .where(
        sql`${schema.paymentLinks.id} = ${state.id} and ${schema.paymentLinks.status} = 'open'`,
      );
  }
  return {
    providerOrderId,
    keyId: deps.payments.publicKey,
    amountPaise: Number(state.amount_paise),
    orderNo: state.order_no,
  };
}

export type LinkPaymentOutcome = 'paid' | 'already_paid' | 'refunded';

/** True when a provider order id belongs to a payment link (webhook routing). */
export async function isPaymentLinkOrder(db: Database, providerOrderId: string) {
  const r = (await db.execute(sql`
    select 1 from ${schema.paymentLinks} where provider_order_id = ${providerOrderId}`)) as unknown as unknown[];
  return r.length > 0;
}

/**
 * A verified payment for a link (checkout callback or webhook). Exactly-once on the locked link
 * row. If the link was closed meanwhile, or the shipment no longer owes that amount (paid at the
 * desk, cancelled), the money goes straight back.
 */
export async function completeLinkPayment(
  deps: LinkCheckoutDeps,
  p: {
    providerOrderId: string;
    providerPaymentId: string;
    amountPaise?: number | null;
    method?: string | null;
    raw?: unknown;
    now?: Date;
  },
): Promise<{ outcome: LinkPaymentOutcome; orderNo: string }> {
  const now = p.now ?? new Date();
  const r = await deps.db.transaction(async (tx) => {
    const [l] = (await tx.execute(sql`
      select l.id, l.status, l.amount_paise, l.order_id, l.shipment_id, o.order_no,
             o.checkout_session_id, o.user_id, s.shipment_no, s.status as shipment_status,
             ${shipmentDue(sql`l.shipment_id`)} as due
        from ${schema.paymentLinks} l
        join ${schema.orders} o on o.id = l.order_id
        join ${schema.shipments} s on s.id = l.shipment_id
       where l.provider_order_id = ${p.providerOrderId} for update of l`)) as unknown as {
      id: string;
      status: string;
      amount_paise: number;
      order_id: string;
      shipment_id: string;
      order_no: string;
      checkout_session_id: string;
      user_id: string;
      shipment_no: string;
      shipment_status: string;
      due: number;
    }[];
    if (!l) throw notFound('payment link');
    if (l.status === 'paid') return { outcome: 'already_paid' as const, l, refund: null };
    const amount = p.amountPaise ?? Number(l.amount_paise);
    const ok =
      l.status === 'open' &&
      !TERMINAL.has(l.shipment_status) &&
      amount === Number(l.amount_paise) &&
      Number(l.due) === Number(l.amount_paise);
    const [pay] = await tx
      .insert(schema.payments)
      .values({
        checkoutSessionId: l.checkout_session_id,
        orderId: l.order_id,
        provider: deps.payments.name,
        providerOrderId: p.providerOrderId,
        providerPaymentId: p.providerPaymentId,
        status: 'captured',
        amountPaise: amount,
        method: p.method ?? null,
        capturedAt: now,
        raw: (p.raw ?? null) as never,
      })
      .onConflictDoNothing()
      .returning({ id: schema.payments.id });
    if (!pay) return { outcome: 'already_paid' as const, l, refund: null };
    if (!ok) {
      await writeAudit(tx, {
        actorType: 'system',
        action: 'payment_link.refund_orphan',
        entityType: 'order',
        entityId: l.order_id,
        after: { shipmentNo: l.shipment_no, amountPaise: amount, linkStatus: l.status },
      });
      return { outcome: 'refunded' as const, l, refund: { paymentId: pay.id, amount } };
    }
    await tx
      .update(schema.paymentLinks)
      .set({ status: 'paid', paymentId: pay.id, paidAt: now, updatedAt: sql`now()` })
      .where(sql`${schema.paymentLinks.id} = ${l.id}`);
    await writeAudit(tx, {
      actorType: 'system',
      action: 'payment_link.paid',
      entityType: 'order',
      entityId: l.order_id,
      after: { shipmentNo: l.shipment_no, amountPaise: amount, linkId: l.id },
    });
    await enqueueNotices(tx, [
      {
        userId: l.user_id,
        templateKey: 'payment.received',
        payload: { orderNo: l.order_no, shipmentId: l.shipment_id, amountPaise: amount },
      },
    ]);
    return { outcome: 'paid' as const, l, refund: null };
  });
  if (r.refund) {
    let status: 'refunded' | 'captured' = 'refunded';
    try {
      await deps.payments.refund({
        paymentId: p.providerPaymentId,
        amountPaise: r.refund.amount,
        idempotencyKey: `orphan-${p.providerPaymentId}`.slice(0, 40),
        notes: { paymentLinkId: r.l.id, reason: 'link no longer payable' },
      });
    } catch {
      status = 'captured'; // the daily payment check lists captured money without a purpose
    }
    await deps.db
      .update(schema.payments)
      .set({ status, updatedAt: sql`now()` })
      .where(sql`${schema.payments.id} = ${r.refund.paymentId}`);
  }
  return { outcome: r.outcome, orderNo: r.l.order_no };
}

/** Verified browser callback after the provider's checkout for a link. */
export async function verifyLinkCallback(
  deps: LinkCheckoutDeps,
  cb: { token: string; providerOrderId: string; providerPaymentId: string; signature: string },
) {
  const link = await linkByToken(deps.db, deps.pepper, cb.token);
  if (!link || link.providerOrderId !== cb.providerOrderId) throw notFound('payment link');
  const ok = deps.payments.verifyCheckout({
    orderId: cb.providerOrderId,
    paymentId: cb.providerPaymentId,
    signature: cb.signature,
  });
  if (!ok) throw new DomainError('payment_unverified', 'we could not verify this payment', 400);
  return completeLinkPayment(deps, {
    providerOrderId: cb.providerOrderId,
    providerPaymentId: cb.providerPaymentId,
  });
}
