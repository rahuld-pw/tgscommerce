import { completeDelivery } from '@gk/core';
import { deliverFieldsSchema } from '@gk/validators';
import { apiError } from '@/server/api';
import { badId, files, formData, fxRoute, missBody, notFoundResponse } from '@/server/api-fx';
import { saveProofPhotos } from '@/server/fulfilment';

export const dynamic = 'force-dynamic';

/**
 * Complete a delivery with the customer's OTP (agent). Multipart: `otp`, optional `lat`/`lng`
 * and up to 4 `photos`. A wrong OTP answers 200 with `ok: false` (the attempt is logged).
 */
export async function POST(
  req: Request,
  rc: RouteContext<'/api/v1/shipments/[shipmentId]/deliver'>,
) {
  const { shipmentId } = await rc.params;
  if (badId(shipmentId)) return notFoundResponse();
  const fd = await formData(req);
  if (fd instanceof Response) return fd;
  const f = deliverFieldsSchema.safeParse(
    Object.fromEntries([...fd].filter(([, v]) => typeof v === 'string')),
  );
  if (!f.success) return apiError(422, 'validation_error', f.error.issues[0]?.message);
  return fxRoute(async ({ deps, actor }) => {
    const photoKeys = await saveProofPhotos(shipmentId, files(fd, 'photos'));
    const r = await completeDelivery(deps, actor, {
      shipmentId,
      otp: f.data.otp,
      ip: actor.ip ?? null,
      lat: f.data.lat ?? null,
      lng: f.data.lng ?? null,
      photoKeys,
    });
    if (!r.ok) return { ...missBody(r, 'OTP'), status: null, refundPaise: 0 };
    return {
      ok: true,
      status: r.status,
      refundPaise: r.refundPaise,
      message: r.status === 'delivered' ? 'Delivered' : 'Returned at the door; refund started',
      attemptsLeft: null,
      lockedUntil: null,
    };
  });
}
