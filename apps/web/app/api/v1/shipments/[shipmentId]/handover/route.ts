import { confirmPickupHandover } from '@gk/core';
import { handoverRequestSchema } from '@gk/validators';
import { parseJson } from '@/server/api';
import { badId, fxRoute, missBody, notFoundResponse } from '@/server/api-fx';

export const dynamic = 'force-dynamic';

/** Pickup desk step 2: the code is checked again and the parcel handed over. */
export async function POST(
  req: Request,
  rc: RouteContext<'/api/v1/shipments/[shipmentId]/handover'>,
) {
  const { shipmentId } = await rc.params;
  if (badId(shipmentId)) return notFoundResponse();
  const body = await parseJson(req, handoverRequestSchema);
  if (body instanceof Response) return body;
  return fxRoute(async ({ deps, actor }) => {
    const r = await confirmPickupHandover(deps, actor, {
      shipmentId,
      code: body.code,
      ip: actor.ip ?? null,
      payment: body.payment
        ? { method: body.payment.method, reference: body.payment.reference ?? null }
        : undefined,
    });
    if (!r.ok) return { ...missBody(r, 'pickup code'), match: null };
    return {
      ok: true,
      match: null,
      message: `Handed over (order ${r.orderNo})`,
      attemptsLeft: null,
      lockedUntil: null,
    };
  });
}
