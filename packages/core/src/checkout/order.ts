import { schema, sql, type Tx, writeAudit } from '@gk/db';
import { apportion } from '@gk/pricing';
import { applyMoves, type LedgerActor, loadSkus, type Move } from '../inventory/ledger';
import { expandKitLines } from '../inventory/reservations';
import type { CartQuote } from '../pricing/quote';
import { enqueueNotices, type Notice } from '../notifications/enqueue';
import { isPositiveInt, readSetting } from '../settings';
import { uuidArray } from '../sql';
import { addDaysIst, istParts } from '../time';
import type { AllocationPlan, PlanShipment } from './allocate';
import { issuePickupCode } from './codes';
import { nextInvoiceNo, nextOrderNo, nextTransferNo } from './numbers';

/** One priced, allocated piece of a cart line (quote line id = `${cartItemId}#${n}`). */
export interface CheckoutLine {
  lineId: string;
  cartItemId: string;
  skuId: string;
  quantity: number;
  shipmentKey: string;
  sourceLocationId: string;
  deselectedComponentIds: string[];
  /** Name labels / covering note (D-130); older sessions lack it. */
  personalisation?: string | null;
  /** Back-ordered: not reserved at checkout; held when stock arrives (D-160). */
  backorder?: boolean;
}

export interface StoredPlan extends AllocationPlan {
  lines: CheckoutLine[];
  pincode: string | null;
  deliveryState: string | null;
}

export interface AddressSnapshot {
  name: string;
  phone: string;
  line1: string;
  line2: string | null;
  landmark: string | null;
  city: string;
  state: string;
  pincode: string;
}

type Session = typeof schema.checkoutSessions.$inferSelect;

export interface PlaceOrderContext {
  pepper: string;
  actor: LedgerActor;
  now: Date;
  paymentId?: string | null;
  /** A store counter sale (D-173): no pickup code, a receipt message instead of "order placed". */
  counter?: boolean;
}

export interface PlacedOrder {
  orderId: string;
  orderNo: string;
  skuIds: string[];
  shipmentIds: string[];
}

/**
 * Turn a paid (or COD / zero-value) checkout session into an order, inside the caller's
 * transaction (PLAN Phase 5 item 4): order + items with price snapshots, shipments + items +
 * first events, reservations committed (or handed to consolidation transfers), coupon
 * redemption confirmed, pickup codes, invoice numbers, notifications queued, cart lines removed.
 */
export async function placeOrder(
  tx: Tx,
  session: Session,
  ctx: PlaceOrderContext,
): Promise<PlacedOrder> {
  const quote = session.pricingSnapshot as CartQuote;
  const plan = session.allocationPlan as StoredPlan;
  const address = session.addressSnapshot as AddressSnapshot | null;
  const now = ctx.now;
  const orderNo = await nextOrderNo(tx, now);

  const [order] = await tx
    .insert(schema.orders)
    .values({
      orderNo,
      userId: session.userId,
      checkoutSessionId: session.id,
      status: 'placed',
      pincode: plan.pincode,
      shipTogether: plan.shipTogether,
      addressSnapshot: address,
      subtotalMrpPaise: quote.totals.mrpPaise,
      subtotalPaise: quote.totals.subtotalPaise,
      offerDiscountPaise: quote.totals.offerDiscountPaise,
      couponDiscountPaise: quote.totals.couponDiscountPaise,
      shippingPaise: quote.totals.shippingPaise,
      taxPaise: quote.totals.cgstPaise + quote.totals.sgstPaise + quote.totals.igstPaise,
      totalPaise: quote.totals.totalPaise,
      couponId: quote.coupon?.couponId ?? null,
      paymentMode: session.paymentMode,
      channel: ctx.counter ? 'counter' : 'online',
      placedAt: now,
    })
    .returning();
  const orderId = order!.id;

  // ---- order items
  const skuIds = [...new Set(plan.lines.map((l) => l.skuId))];
  const [kinds, hsn, comps] = await Promise.all([
    loadSkus(tx, { ids: skuIds }),
    tx.execute(sql`
      select s.id, coalesce(s.hsn_code, p.hsn_code) as hsn
      from ${schema.skus} s join ${schema.products} p on p.id = s.product_id
      where s.id = any(${uuidArray(skuIds)})`) as unknown as Promise<{ id: string; hsn: string }[]>,
    tx.execute(sql`
      select c.kit_sku_id, c.component_sku_id, c.quantity, c.optional, s.sku_code, s.title, s.price_paise
      from ${schema.kitComponents} c join ${schema.skus} s on s.id = c.component_sku_id
      where c.kit_sku_id = any(${uuidArray(skuIds)}) order by c.sort`) as unknown as Promise<
      {
        kit_sku_id: string;
        component_sku_id: string;
        quantity: number;
        optional: boolean;
        sku_code: string;
        title: string;
        price_paise: number;
      }[]
    >,
  ]);
  const kindOf = new Map(kinds.map((k) => [k.id, k.kind]));
  const hsnOf = new Map(hsn.map((h) => [h.id, h.hsn]));
  const shipByKey = new Map(plan.shipments.map((s) => [s.key, s]));
  const qLines = new Map(quote.lines.map((l) => [l.lineId, l]));
  const qItems = new Map(quote.items.map((i) => [i.lineId, i]));

  // Shipping charged per shipment, spread over its lines by value (largest remainder).
  const shippingAlloc = new Map<string, number>();
  for (const s of quote.shipments) {
    const ls = quote.lines.filter((l) => l.shipmentKey === s.key);
    const shares = apportion(
      s.chargedPaise,
      ls.map((l) => l.netPaise),
    );
    ls.forEach((l, i) => shippingAlloc.set(l.lineId, shares[i]!));
  }

  const itemRows = plan.lines.map((pl) => {
    const q = qLines.get(pl.lineId);
    const info = qItems.get(pl.lineId);
    if (!q || !info) throw new Error(`checkout snapshot is missing line ${pl.lineId}`);
    const isKit = kindOf.get(pl.skuId) !== 'standard';
    const removed = new Set(pl.deselectedComponentIds);
    const kitComponents = isKit
      ? comps
          .filter((c) => c.kit_sku_id === pl.skuId)
          .map((c) => ({
            skuId: c.component_sku_id,
            skuCode: c.sku_code,
            title: c.title,
            quantity: c.quantity,
            optional: c.optional,
            selected: !removed.has(c.component_sku_id),
            unitPricePaise: c.price_paise,
          }))
      : null;
    return {
      orderId,
      skuId: pl.skuId,
      productName: info.productName,
      skuTitle: info.title,
      isKit,
      kitComponentsSnapshot: kitComponents,
      quantity: pl.quantity,
      mrpPaise: q.unitMrpPaise,
      unitPricePaise: q.unitPricePaise,
      offerTierId: q.offers[0]?.tierId ?? null,
      offerDiscountPaise: q.offerDiscountPaise,
      couponDiscountPaise: q.couponDiscountPaise,
      shippingAllocPaise: shippingAlloc.get(pl.lineId) ?? 0,
      lineTotalPaise: q.netPaise,
      personalisation: pl.personalisation ?? null,
      taxablePaise: q.gst.taxablePaise,
      gstRateBp: q.gstRateBp,
      cgstPaise: q.gst.cgstPaise,
      sgstPaise: q.gst.sgstPaise,
      igstPaise: q.gst.igstPaise,
      hsnCode: hsnOf.get(pl.skuId) ?? '',
      fulfilmentMode: shipByKey.get(pl.shipmentKey)!.mode,
      priceSnapshot: { ...q, skuCode: info.skuCode, pricedAt: quote.pricedAt },
    };
  });
  const items = await tx
    .insert(schema.orderItems)
    .values(itemRows)
    .returning({ id: schema.orderItems.id });
  const itemIdOf = new Map(plan.lines.map((l, i) => [l.lineId, items[i]!.id]));

  // ---- consolidation transfers (ship-together): the stock held at each source moves from the
  // checkout reservation to an approved transfer hold.
  const transferIds: string[] = [];
  const transferredFrom = new Set(plan.transfers.map((t) => t.fromLocationId));
  if (plan.transfers.length) {
    const held = await tx
      .select()
      .from(schema.stockReservations)
      .where(
        sql`${schema.stockReservations.checkoutSessionId} = ${session.id} and ${schema.stockReservations.status} = 'active' and ${schema.stockReservations.locationId} = any(${uuidArray([...transferredFrom])})`,
      )
      .orderBy(schema.stockReservations.skuId)
      .for('update');
    for (const t of plan.transfers) {
      const transferNo = await nextTransferNo(tx);
      const stock = await expandKitLines(
        tx,
        t.parts.map((p) => ({
          skuId: p.skuId,
          locationId: t.fromLocationId,
          quantity: p.quantity,
          deselectedComponentSkuIds: plan.lines.find((l) => l.lineId.startsWith(`${p.lineId}#`))
            ?.deselectedComponentIds,
        })),
      );
      const [row] = await tx
        .insert(schema.stockTransfers)
        .values({
          transferNo,
          fromLocationId: t.fromLocationId,
          toLocationId: t.toLocationId,
          status: 'approved',
          reason: 'consolidation',
          orderId,
          notes: `Ship-together for ${orderNo}`,
        })
        .returning({ id: schema.stockTransfers.id });
      transferIds.push(row!.id);
      await tx
        .insert(schema.stockTransferItems)
        .values(
          stock.map((s) => ({ transferId: row!.id, skuId: s.skuId, qtyRequested: s.quantity })),
        );
      const moves: Move[] = [];
      for (const s of stock) {
        moves.push(
          {
            skuId: s.skuId,
            locationId: t.fromLocationId,
            type: 'release',
            reserved: -s.quantity,
            refType: 'checkout',
            refId: session.id,
            reason: `to transfer ${transferNo}`,
          },
          {
            skuId: s.skuId,
            locationId: t.fromLocationId,
            type: 'reservation',
            reserved: s.quantity,
            refType: 'transfer',
            refId: row!.id,
            reason: transferNo,
          },
        );
      }
      await applyMoves(tx, moves, ctx.actor);
      await writeAudit(tx, {
        actorType: ctx.actor.actorType,
        actorId: ctx.actor.actorId ?? null,
        action: 'transfer.request',
        entityType: 'stock_transfer',
        entityId: row!.id,
        after: { transferNo, reason: 'consolidation', orderNo, lines: stock },
      });
    }
    if (held.length)
      await tx
        .update(schema.stockReservations)
        .set({ status: 'released', updatedAt: sql`now()` })
        .where(sql`${schema.stockReservations.id} = any(${uuidArray(held.map((h) => h.id))})`);
  }
  await tx
    .update(schema.stockReservations)
    .set({ status: 'committed', updatedAt: sql`now()` })
    .where(
      sql`${schema.stockReservations.checkoutSessionId} = ${session.id} and ${schema.stockReservations.status} = 'active'`,
    );

  // ---- shipments
  const pickupDays = await readSetting(tx, 'pickup_expiry_days', 7, isPositiveInt);
  const today = istParts(now).date;
  const used = plan.shipments.filter((s) => plan.lines.some((l) => l.shipmentKey === s.key));
  const locs = await tx
    .select({ id: schema.locations.id, code: schema.locations.code, gstin: schema.locations.gstin })
    .from(schema.locations)
    .where(sql`${schema.locations.id} = any(${uuidArray(used.map((s) => s.locationId))})`);
  const locOf = new Map(locs.map((l) => [l.id, l]));
  const [profile] = await tx
    .select({ name: schema.profiles.fullName, phone: schema.profiles.phone })
    .from(schema.profiles)
    .where(sql`${schema.profiles.id} = ${session.userId}`);
  const buyer = address
    ? { name: address.name, phone: address.phone, address }
    : { name: profile?.name ?? '', phone: profile?.phone ?? '', address: null };

  const shipmentIds: string[] = [];
  const notices: Notice[] = [];
  let n = 0;
  for (const s of used) {
    n += 1;
    const status = s.backorder
      ? 'awaiting_stock'
      : s.awaitingTransfer
        ? 'awaiting_transfer'
        : 'confirmed';
    const eta = etaDates(s, today);
    const [ship] = await tx
      .insert(schema.shipments)
      .values({
        shipmentNo: `${orderNo}-${n}`,
        orderId,
        locationId: s.locationId,
        mode: s.mode,
        status,
        consolidationTransferId: s.awaitingTransfer ? (transferIds[0] ?? null) : null,
        openBox: s.openBox,
        etaMinDate: eta.min,
        etaMaxDate: eta.max,
        pickupWindow:
          s.mode === 'pickup' && s.readyDate && !ctx.counter
            ? { readyDate: s.readyDate, collectBy: addDaysIst(s.readyDate, pickupDays) }
            : null,
      })
      .returning({ id: schema.shipments.id });
    const shipmentId = ship!.id;
    shipmentIds.push(shipmentId);

    const lines = plan.lines.filter((l) => l.shipmentKey === s.key);
    // Stock from this location is reserved here already; transferred stock is held on arrival.
    // Back-ordered lines hold nothing until stock arrives (fillBackorders, D-160).
    const held = (l: CheckoutLine) => !l.backorder && l.sourceLocationId === s.locationId;
    const rows: (typeof schema.shipmentItems.$inferInsert)[] = [];
    for (const l of lines) {
      const orderItemId = itemIdOf.get(l.lineId)!;
      if (kindOf.get(l.skuId) === 'virtual_kit') {
        const removed = new Set(l.deselectedComponentIds);
        for (const c of comps.filter(
          (c) => c.kit_sku_id === l.skuId && !removed.has(c.component_sku_id),
        ))
          rows.push({
            shipmentId,
            orderItemId,
            componentSkuId: c.component_sku_id,
            quantity: c.quantity * l.quantity,
            sourceLocationId: l.sourceLocationId,
            heldQty: held(l) ? c.quantity * l.quantity : 0,
          });
      } else {
        rows.push({
          shipmentId,
          orderItemId,
          quantity: l.quantity,
          sourceLocationId: l.sourceLocationId,
          heldQty: held(l) ? l.quantity : 0,
        });
      }
    }
    await tx.insert(schema.shipmentItems).values(rows);
    await tx.insert(schema.shipmentEvents).values({
      shipmentId,
      fromStatus: null,
      toStatus: status,
      actorType: ctx.actor.actorType,
      actorId: ctx.actor.actorId ?? null,
      reason: 'order placed',
      meta: { orderNo, paymentMode: session.paymentMode },
    });

    // Ship-together pickups get their code now too; it only works once ready (D-068).
    if (s.mode === 'pickup' && !ctx.counter) {
      const code = issuePickupCode(ctx.pepper);
      await tx.insert(schema.verificationCodes).values({
        shipmentId,
        kind: 'pickup_code',
        codeHash: code.codeHash,
        hint: code.hint,
        codeCipher: code.codeCipher,
      });
      if (buyer.phone)
        notices.push({
          userId: session.userId,
          templateKey: 'pickup.code',
          // The sender decrypts the code at send time; it is never stored in clear.
          payload: { orderNo, shipmentId },
          phone: buyer.phone,
        });
    }

    const loc = locOf.get(s.locationId)!;
    const shipLines = quote.lines.filter((q) => q.shipmentKey === s.key);
    const shipQuote = quote.shipments.find((q) => q.key === s.key);
    const sum = (
      f: (g: {
        taxablePaise: number;
        cgstPaise: number;
        sgstPaise: number;
        igstPaise: number;
      }) => number,
    ) => shipLines.reduce((a, q) => a + f(q.gst), 0) + (shipQuote ? f(shipQuote.gst) : 0);
    await tx.insert(schema.invoices).values({
      invoiceNo: await nextInvoiceNo(tx, loc, now),
      shipmentId,
      sellerLocationId: s.locationId,
      sellerGstin: loc.gstin,
      buyerSnapshot: buyer,
      placeOfSupplyState:
        s.mode === 'pickup' || !plan.deliveryState
          ? await stateOf(tx, s.locationId)
          : plan.deliveryState,
      totals: {
        goodsPaise: shipLines.reduce((a, q) => a + q.netPaise, 0),
        shippingPaise: shipQuote?.chargedPaise ?? 0,
        taxablePaise: sum((g) => g.taxablePaise),
        cgstPaise: sum((g) => g.cgstPaise),
        sgstPaise: sum((g) => g.sgstPaise),
        igstPaise: sum((g) => g.igstPaise),
        totalPaise: shipLines.reduce((a, q) => a + q.netPaise, 0) + (shipQuote?.chargedPaise ?? 0),
        shipping: shipQuote
          ? {
              chargedPaise: shipQuote.chargedPaise,
              gstRateBp: shipQuote.gstRateBp,
              ...shipQuote.gst,
            }
          : null,
      },
      issuedAt: now,
    });
  }

  // ---- coupon, payment link, cart, notifications, audit
  await tx
    .update(schema.couponRedemptions)
    .set({ status: 'confirmed', orderId, updatedAt: sql`now()` })
    .where(sql`${schema.couponRedemptions.checkoutSessionId} = ${session.id}`);
  await tx
    .update(schema.payments)
    .set({ orderId, updatedAt: sql`now()` })
    .where(sql`${schema.payments.checkoutSessionId} = ${session.id}`);
  const cartItemIds = [...new Set(plan.lines.map((l) => l.cartItemId))];
  await tx
    .delete(schema.cartItems)
    .where(
      sql`${schema.cartItems.cartId} = ${session.cartId} and ${schema.cartItems.id} = any(${uuidArray(cartItemIds)})`,
    );
  await tx
    .update(schema.carts)
    .set({ couponCode: null, updatedAt: sql`now()` })
    .where(sql`${schema.carts.id} = ${session.cartId}`);
  notices.unshift({
    userId: session.userId,
    templateKey: ctx.counter ? 'counter.receipt' : 'order.placed',
    payload: {
      orderNo,
      totalPaise: quote.totals.totalPaise,
      // The store's name for the receipt.
      ...(ctx.counter ? { shipmentId: shipmentIds[0] } : {}),
    },
    phone: buyer.phone,
  });
  await enqueueNotices(tx, notices);
  await writeAudit(tx, {
    actorType: ctx.actor.actorType,
    actorId: ctx.actor.actorId ?? null,
    action: 'order.place',
    entityType: 'order',
    entityId: orderId,
    after: {
      orderNo,
      checkoutSessionId: session.id,
      totalPaise: quote.totals.totalPaise,
      paymentMode: session.paymentMode,
      paymentId: ctx.paymentId ?? null,
      shipments: used.map((s) => ({ key: s.key, mode: s.mode, locationId: s.locationId })),
    },
  });

  const stockSkus = await expandKitLines(
    tx,
    plan.lines.map((l) => ({
      skuId: l.skuId,
      locationId: l.sourceLocationId,
      quantity: l.quantity,
    })),
  ).catch(() => []);
  return { orderId, orderNo, skuIds: stockSkus.map((s) => s.skuId), shipmentIds };
}

function etaDates(s: PlanShipment, today: string) {
  if (s.mode === 'pickup') {
    const d = s.readyDate ?? today;
    return { min: d, max: d };
  }
  return { min: addDaysIst(today, s.etaMinDays), max: addDaysIst(today, s.etaMaxDays) };
}

async function stateOf(tx: Tx, locationId: string): Promise<string> {
  const [l] = await tx
    .select({ state: schema.locations.state })
    .from(schema.locations)
    .where(sql`${schema.locations.id} = ${locationId}`);
  return l?.state ?? '';
}
