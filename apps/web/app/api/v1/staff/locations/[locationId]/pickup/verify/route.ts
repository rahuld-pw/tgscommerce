import { pickupUpiUri, verifyPickup } from '@gk/core';
import { siteBrand } from '@/server/brand';
import { pickupVerifyRequestSchema } from '@gk/validators';
import { parseJson } from '@/server/api';
import { badId, fxRoute, missBody, notFoundResponse } from '@/server/api-fx';

export const dynamic = 'force-dynamic';

/**
 * Pickup desk step 1: check a code (typed on the keypad, or a scanned QR
 * `GKPICKUP:<shipmentNo>:<code>`). Nothing changes on a match; hand over with
 * POST /shipments/{id}/handover.
 */
export async function POST(
  req: Request,
  rc: RouteContext<'/api/v1/staff/locations/[locationId]/pickup/verify'>,
) {
  const { locationId } = await rc.params;
  if (badId(locationId)) return notFoundResponse();
  const body = await parseJson(req, pickupVerifyRequestSchema);
  if (body instanceof Response) return body;
  const qr = /^GKPICKUP:([A-Z0-9/-]+):(\d{6})$/i.exec(body.code);
  const code = qr ? qr[2]! : body.code;
  const ref = qr ? qr[1]! : (body.ref ?? null);
  return fxRoute(async ({ deps, actor }) => {
    const r = await verifyPickup(deps, actor, {
      locationId,
      code,
      shipmentRef: ref,
      ip: actor.ip ?? null,
    });
    if (!r.ok) return { ...missBody(r, 'pickup code'), match: null };
    const { ok: _ok, ...match } = r;
    const upiUri = await pickupUpiUri(deps.db, {
      amountPaise: r.collectPaise,
      shipmentNo: r.shipmentNo,
      orderNo: r.orderNo,
      fallbackName: (await siteBrand()).name,
    });
    return {
      ok: true,
      match: { ...match, upiUri },
      message: null,
      attemptsLeft: null,
      lockedUntil: null,
    };
  });
}
