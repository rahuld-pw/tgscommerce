'use server';

import { isAdmin } from '@gk/auth/roles';
import {
  adminDeliveryFallback,
  assertVerified,
  assignAgent,
  cancelOrder,
  cancelShipment,
  completeDelivery,
  confirmPickupHandover,
  decideReturn,
  dispatchDelivery,
  failDelivery,
  forbidden,
  fulfilmentTx,
  invalid,
  markManualRefundPaid,
  markPacked,
  markReturnPickedUp,
  type PickupMatch,
  processRefund,
  reallocateShipment,
  receiveReturn,
  recordOpenBox,
  requestReturn,
  rescheduleDelivery,
  resendDeliveryOtp,
  type ReturnReason,
  startPacking,
  verifyPickup,
} from '@gk/core';
import { returnReasonSchema } from '@gk/validators';
import { type FormState, int, nullable, str } from '@/server/admin-action';
import { runFx, saveProofPhotos } from '@/server/fulfilment';

/**
 * Fulfilment form actions for the store panel, the agent screen, admin pages and the customer's
 * order page. They only read the form: each core service checks who may do what.
 */
type Action = (prev: FormState, fd: FormData) => Promise<FormState>;

const req = (fd: FormData, k: string) => str(fd, k) ?? '';
const version = (fd: FormData) => int(fd, 'version') ?? null;
const num = (fd: FormData, k: string) => {
  const v = str(fd, k);
  return v === undefined ? null : Number(v);
};

// ---------- store ----------

export const startPackingAction: Action = async (_p, fd) =>
  runFx(['store', 'admin'], async (deps, actor) => {
    await startPacking(deps, actor, {
      shipmentId: req(fd, 'shipmentId'),
      expectVersion: version(fd),
    });
    return 'Packing started';
  });

export const markPackedAction: Action = async (_p, fd) =>
  runFx(['store', 'admin'], async (deps, actor) => {
    const r = await markPacked(deps, actor, {
      shipmentId: req(fd, 'shipmentId'),
      expectVersion: version(fd),
    });
    return r.status === 'ready_for_pickup' ? 'Ready for pickup; the customer was told' : 'Packed';
  });

export const assignAgentAction: Action = async (_p, fd) =>
  runFx(['store', 'admin'], async (deps, actor) => {
    await assignAgent(deps, actor, {
      shipmentId: req(fd, 'shipmentId'),
      agentId: nullable(fd, 'agentId'),
    });
    return 'Agent saved';
  });

export const dispatchAction: Action = async (_p, fd) =>
  runFx(['store', 'agent'], async (deps, actor) => {
    await dispatchDelivery(deps, actor, {
      shipmentId: req(fd, 'shipmentId'),
      expectVersion: version(fd),
    });
    return 'Out for delivery; the customer has the OTP';
  });

export type VerifyState =
  (NonNullable<FormState> & { match?: PickupMatch & { code: string } }) | null;

/** Pickup desk step 1: check the code (nothing changes on a match). */
export async function verifyPickupAction(_p: VerifyState, fd: FormData): Promise<VerifyState> {
  let match: (PickupMatch & { code: string }) | undefined;
  // A scanned QR carries "GKPICKUP:<shipmentNo>:<code>".
  const raw = req(fd, 'code');
  const qr = /^GKPICKUP:([A-Z0-9/-]+):(\d{6})$/i.exec(raw);
  const code = qr ? qr[2]! : raw;
  const ref = qr ? qr[1]! : (nullable(fd, 'ref') ?? null);
  const state = await runFx(['store', 'admin'], async (deps, actor) => {
    const r = await verifyPickup(deps, actor, {
      locationId: req(fd, 'locationId'),
      code,
      shipmentRef: ref,
      ip: actor.ip ?? null,
    });
    assertVerified(r, 'pickup code');
    match = { ...r, code: code.replace(/\D/g, '') };
    return `Code matches ${r.shipmentNo}`;
  });
  return state ? { ...state, match } : null;
}

/** Pickup desk step 2: the code travels with the form and is checked again. */
export const handoverAction: Action = async (_p, fd) =>
  runFx(['store', 'admin'], async (deps, actor) => {
    const r = await confirmPickupHandover(deps, actor, {
      shipmentId: req(fd, 'shipmentId'),
      code: req(fd, 'code'),
      ip: actor.ip ?? null,
    });
    assertVerified(r, 'pickup code');
    return `Handed over (order ${r.orderNo})`;
  });

export const decideReturnAction: Action = async (_p, fd) =>
  runFx(['store', 'admin'], async (deps, actor) => {
    const approve = str(fd, 'decision') === 'approve';
    await decideReturn(deps, actor, {
      returnId: req(fd, 'returnId'),
      approve,
      note: nullable(fd, 'note'),
    });
    return approve ? 'Return approved' : 'Return rejected';
  });

export const returnPickedUpAction: Action = async (_p, fd) =>
  runFx(['store', 'agent', 'admin'], async (deps, actor) => {
    await markReturnPickedUp(deps, actor, req(fd, 'returnId'));
    return 'Marked as collected';
  });

export const receiveReturnAction: Action = async (_p, fd) =>
  runFx(['store', 'admin'], async (deps, actor) => {
    const items = fd
      .getAll('returnItemId')
      .filter((v): v is string => typeof v === 'string')
      .map((id) => ({
        returnItemId: id,
        condition:
          str(fd, `condition.${id}`) === 'damaged' ? ('damaged' as const) : ('resellable' as const),
      }));
    await receiveReturn(deps, actor, {
      returnId: req(fd, 'returnId'),
      items,
      note: nullable(fd, 'note'),
    });
    return 'Received';
  });

// ---------- admin ----------

export const cancelShipmentAction: Action = async (_p, fd) =>
  runFx('admin', async (deps, actor) => {
    const r = await cancelShipment(deps, actor, {
      shipmentId: req(fd, 'shipmentId'),
      reason: req(fd, 'reason'),
    });
    return r.refundPaise ? 'Cancelled; refund started' : 'Cancelled';
  });

export const reallocateAction: Action = async (_p, fd) =>
  runFx('admin', async (deps, actor) => {
    await reallocateShipment(deps, actor, {
      shipmentId: req(fd, 'shipmentId'),
      locationId: req(fd, 'locationId'),
      reason: req(fd, 'reason'),
    });
    return 'Moved; a new invoice was issued';
  });

export const fallbackAction: Action = async (_p, fd) =>
  runFx('admin', async (deps, actor) => {
    const shipmentId = req(fd, 'shipmentId');
    const photoKeys = await saveProofPhotos(shipmentId, fd.getAll('photos'));
    await adminDeliveryFallback(deps, actor, { shipmentId, reason: req(fd, 'reason'), photoKeys });
    return 'Marked delivered';
  });

export const markRefundPaidAction: Action = async (_p, fd) =>
  runFx('admin', async (deps, actor) => {
    if (!isAdmin(actor.user)) throw forbidden('only admins record payouts');
    const note = req(fd, 'note');
    if (note.length < 3) throw invalid('say how it was paid back');
    await fulfilmentTx(deps, actor, (fx) => markManualRefundPaid(fx, req(fd, 'refundId'), note));
    return 'Recorded';
  });

export const retryRefundAction: Action = async (_p, fd) =>
  runFx('admin', async (deps, actor) => {
    if (!isAdmin(actor.user)) throw forbidden('only admins retry refunds');
    const r = await processRefund(deps, req(fd, 'refundId'));
    return r === 'processed' ? 'Refunded' : `Still ${r}`;
  });

// ---------- agent ----------

export const openBoxAction: Action = async (_p, fd) =>
  runFx('agent', async (deps, actor) => {
    const shipmentId = req(fd, 'shipmentId');
    const ids = fd.getAll('itemId').filter((v): v is string => typeof v === 'string');
    const results = [];
    for (const id of ids) {
      const ok = str(fd, `result.${id}`) !== 'rejected';
      const [photoKey] = ok ? [] : await saveProofPhotos(shipmentId, fd.getAll(`photo.${id}`));
      results.push({
        shipmentItemId: id,
        ok,
        reason: ok ? null : nullable(fd, `reason.${id}`),
        photoKey: photoKey ?? null,
      });
    }
    await recordOpenBox(deps, actor, { shipmentId, results });
    return 'Checklist saved';
  });

export const completeDeliveryAction: Action = async (_p, fd) =>
  runFx('agent', async (deps, actor) => {
    const shipmentId = req(fd, 'shipmentId');
    const photoKeys = await saveProofPhotos(shipmentId, fd.getAll('photos'));
    const r = await completeDelivery(deps, actor, {
      shipmentId,
      otp: req(fd, 'otp'),
      ip: actor.ip ?? null,
      lat: num(fd, 'lat'),
      lng: num(fd, 'lng'),
      photoKeys,
    });
    assertVerified(r, 'OTP');
    return r.status === 'delivered' ? 'Delivered' : 'Returned at the door; refund started';
  });

export const resendOtpAction: Action = async (_p, fd) =>
  runFx(['agent', 'store', 'admin'], async (deps, actor) => {
    await resendDeliveryOtp(deps, actor, req(fd, 'shipmentId'));
    return 'OTP sent again';
  });

export const failDeliveryAction: Action = async (_p, fd) =>
  runFx('agent', async (deps, actor) => {
    const shipmentId = req(fd, 'shipmentId');
    const photoKeys = await saveProofPhotos(shipmentId, fd.getAll('photos'));
    const detail = nullable(fd, 'detail');
    await failDelivery(deps, actor, {
      shipmentId,
      reason: [str(fd, 'reason'), detail].filter(Boolean).join(': '),
      lat: num(fd, 'lat'),
      lng: num(fd, 'lng'),
      photoKeys,
    });
    return 'Recorded';
  });

/** Store staff (and the customer, from the API later) pick the new date. */
export const rescheduleAction: Action = async (_p, fd) =>
  runFx(['store', 'admin'], async (deps, actor) => {
    await rescheduleDelivery(deps, actor, {
      shipmentId: req(fd, 'shipmentId'),
      date: req(fd, 'date'),
      note: nullable(fd, 'note'),
    });
    return 'Rescheduled';
  });

// ---------- customer ----------

export const cancelOrderAction: Action = async (_p, fd) =>
  runFx(
    'customer',
    async (deps, actor) => {
      await cancelOrder(deps, actor, { orderNo: req(fd, 'orderNo'), reason: req(fd, 'reason') });
      return 'Cancelled';
    },
    [`/orders/${req(fd, 'orderNo')}`, '/account/orders'],
  );

export const requestReturnAction: Action = async (_p, fd) =>
  runFx(
    'customer',
    async (deps, actor) => {
      const lines: { orderItemId: string; quantity: number; reason: ReturnReason }[] = [];
      for (const id of fd.getAll('orderItemId').filter((v): v is string => typeof v === 'string')) {
        const quantity = int(fd, `qty.${id}`) ?? 0;
        if (!quantity) continue;
        lines.push({
          orderItemId: id,
          quantity,
          reason: returnReasonSchema.parse(str(fd, `reason.${id}`)),
        });
      }
      await requestReturn(deps, actor, {
        orderNo: req(fd, 'orderNo'),
        lines,
        note: nullable(fd, 'note'),
      });
      return 'Return requested';
    },
    [`/orders/${req(fd, 'orderNo')}`],
  );
