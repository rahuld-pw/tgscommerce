'use server';

import { stockAlertsSoon } from '@/server/services';
import { redirect } from 'next/navigation';
import type { Route } from 'next';
import {
  addCountItem,
  assertAtLocation,
  setStoreCapacity,
  adjustStock,
  approveTransfer,
  assembleKits,
  cancelTransfer,
  decideCount,
  dispatchTransfer,
  forbidden,
  invalid,
  receiveStock,
  receiveTransfer,
  reconcileInventory,
  recordCounts,
  requestTransfer,
  setReorderLevel,
  startCount,
  submitCount,
  DELIVERY_DAYS,
  parseWindows,
  setDeliveryWindows,
  type Weekday,
} from '@gk/core';
import { isAdmin } from '@gk/auth/roles';
import { format, t } from '@/lib/i18n';
import { parseStockLines, readNumberMap, readTextMap } from '@/lib/inventory-lines';
import { type FormState, int, nullable, runStore, str } from '@/server/admin-action';

/**
 * Inventory form actions shared by the store panel and the admin panel. Every service checks
 * the actor's role at the location itself; these only read the form.
 */
type Action = (prev: FormState, fd: FormData) => Promise<FormState>;

const req = (fd: FormData, k: string) => str(fd, k) ?? '';

export const receiveAction: Action = async (_p, fd) =>
  runStore(async (ctx) => {
    const lines = parseStockLines(req(fd, 'lines'), { withCost: true });
    const r = await receiveStock(ctx, {
      locationId: req(fd, 'locationId'),
      supplierName: req(fd, 'supplierName'),
      invoiceNo: nullable(fd, 'invoiceNo'),
      invoiceDate: nullable(fd, 'invoiceDate'),
      notes: nullable(fd, 'notes'),
      lines,
    });
    stockAlertsSoon();
    return `Received ${r.lines} line(s)`;
  });

export const adjustAction: Action = async (_p, fd) =>
  runStore(async (ctx) => {
    const kind = str(fd, 'kind') === 'damage' ? 'damage' : 'adjustment';
    const raw = (str(fd, 'delta') ?? '').replace('−', '-');
    const after = await adjustStock(ctx, {
      locationId: req(fd, 'locationId'),
      skuId: req(fd, 'skuId'),
      kind,
      delta: raw === '' ? Number.NaN : Number(raw),
      reason: req(fd, 'reason'),
    });
    stockAlertsSoon();
    return `Saved. On hand is now ${after.onHand}.`;
  });

export const reorderAction: Action = async (_p, fd) =>
  runStore(async (ctx) => {
    await setReorderLevel(ctx, {
      locationId: req(fd, 'locationId'),
      skuId: req(fd, 'skuId'),
      reorderLevel: int(fd, 'reorderLevel') ?? 0,
    });
  });

export const requestTransferAction: Action = async (_p, fd) => {
  let target: string | null = null;
  const state = await runStore(async (ctx) => {
    const r = await requestTransfer(ctx, {
      fromLocationId: req(fd, 'fromLocationId'),
      toLocationId: req(fd, 'toLocationId'),
      notes: nullable(fd, 'notes'),
      lines: parseStockLines(req(fd, 'lines')),
    });
    const base = str(fd, 'basePath') ?? '/admin/transfers';
    target = `${base}/${r.id}`;
    return `${r.transferNo} ${t.inventory.status[r.status].toLowerCase()}`;
  });
  if (state?.ok && target) redirect(target as Route);
  return state;
};

export const approveTransferAction: Action = async (_p, fd) =>
  runStore(async (ctx) => {
    await approveTransfer(ctx, req(fd, 'transferId'));
    return t.inventory.status.approved;
  });

export const dispatchTransferAction: Action = async (_p, fd) =>
  runStore(async (ctx) => {
    const qty = readNumberMap(fd, 'qty:');
    await dispatchTransfer(ctx, {
      transferId: req(fd, 'transferId'),
      lines: [...qty].map(([itemId, q]) => ({ itemId, quantity: q ?? 0 })),
    });
    return t.inventory.status.dispatched;
  });

export const receiveTransferAction: Action = async (_p, fd) =>
  runStore(async (ctx) => {
    const qty = readNumberMap(fd, 'qty:');
    const notes = readTextMap(fd, 'note:');
    const r = await receiveTransfer(ctx, {
      transferId: req(fd, 'transferId'),
      lines: [...qty].map(([itemId, q]) => ({
        itemId,
        quantity: q ?? Number.NaN,
        note: notes.get(itemId) || null,
      })),
    });
    stockAlertsSoon();
    return r.discrepancies
      ? `Received with ${r.discrepancies} discrepancy note(s)`
      : t.inventory.status.received;
  });

export const cancelTransferAction: Action = async (_p, fd) =>
  runStore(async (ctx) => {
    await cancelTransfer(ctx, { transferId: req(fd, 'transferId'), reason: req(fd, 'reason') });
    return t.inventory.status.cancelled;
  });

export const startCountAction: Action = async (_p, fd) => {
  let target: string | null = null;
  const state = await runStore(async (ctx) => {
    const locationId = req(fd, 'locationId');
    const r = await startCount(ctx, {
      locationId,
      categoryId: nullable(fd, 'categoryId'),
      note: nullable(fd, 'note'),
    });
    target = `/store/${locationId}/counts/${r.id}`;
  });
  if (state?.ok && target) redirect(target as Route);
  return state;
};

export const saveCountAction: Action = async (_p, fd) =>
  runStore(async (ctx) => {
    const counted = readNumberMap(fd, 'count:');
    for (const v of counted.values()) {
      if (v !== null && (!Number.isInteger(v) || v < 0)) {
        throw invalid('counted quantities must be whole numbers, 0 or more');
      }
    }
    const countId = req(fd, 'countId');
    const lines = [...counted].map(([itemId, countedQty]) => ({ itemId, countedQty }));
    const r = await recordCounts(ctx, { countId, lines });
    if (fd.get('intent') === 'submit') {
      await submitCount(ctx, countId);
      return t.inventory.status.submitted;
    }
    return `Saved ${r.updated} line(s)`;
  });

export const addCountItemAction: Action = async (_p, fd) =>
  runStore(async (ctx) => {
    await addCountItem(ctx, { countId: req(fd, 'countId'), skuCode: req(fd, 'skuCode') });
    return 'Added';
  });

export const decideCountAction: Action = async (_p, fd) =>
  runStore(async (ctx) => {
    const approve = fd.get('decision') === 'approve';
    const r = await decideCount(ctx, {
      countId: req(fd, 'countId'),
      approve,
      reason: nullable(fd, 'reason'),
    });
    stockAlertsSoon();
    return approve
      ? `${t.inventory.status.approved}: ${r.adjusted} stock change(s) posted`
      : t.inventory.status.rejected;
  });

export const assembleAction: Action = async (_p, fd) =>
  runStore(async (ctx) => {
    const q = int(fd, 'quantity');
    const r = await assembleKits(ctx, {
      locationId: req(fd, 'locationId'),
      kitSkuId: req(fd, 'kitSkuId'),
      quantity: q ?? Number.NaN,
    });
    return `Done. Kits on hand: ${r.kitOnHand}`;
  });

export const reconcileAction: Action = async () =>
  runStore(async (ctx) => {
    if (!isAdmin(ctx.actor)) throw forbidden('admins only');
    const r = await reconcileInventory(ctx.db);
    return r.ledgerMismatches || r.inTransitMismatches
      ? format(t.inventory.reconcileBad, {
          ledger: r.ledgerMismatches,
          transit: r.inTransitMismatches,
        })
      : t.inventory.reconcileOk;
  }, []);

/** Peak-season capacity of a store: pickup slots and the daily packing target (managers). */
export const saveStoreCapacityAction = async (
  locationId: string,
  _: FormState,
  fd: FormData,
): Promise<FormState> =>
  runStore(
    async (ctx) => {
      assertAtLocation(ctx.actor, locationId, 'manager');
      await setStoreCapacity(ctx.db, ctx.actor.userId, locationId, {
        slotMinutes: int(fd, 'slotMinutes') ?? null,
        slotCapacity: int(fd, 'slotCapacity') ?? null,
        dailyPackTarget: int(fd, 'dailyTarget') ?? null,
      });
    },
    [`/store/${locationId}/today`],
  );

/** Delivery windows of a store (D-165, managers). */
export const saveDeliveryWindowsAction = async (
  locationId: string,
  _: FormState,
  fd: FormData,
): Promise<FormState> =>
  runStore(
    async (ctx) => {
      const days = fd
        .getAll('days')
        .map(String)
        .filter((d): d is Weekday => (DELIVERY_DAYS as string[]).includes(d));
      await setDeliveryWindows(ctx, locationId, {
        windows: parseWindows(str(fd, 'windows') ?? ''),
        days,
        capacity: int(fd, 'capacity') ?? null,
      });
      return t.deliverySlots.saved;
    },
    [`/store/${locationId}/today`],
  );
