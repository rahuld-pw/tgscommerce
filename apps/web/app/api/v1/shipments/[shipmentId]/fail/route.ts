import { failDelivery, shipmentDetail } from '@gk/core';
import { failFieldsSchema } from '@gk/validators';
import { apiError } from '@/server/api';
import { badId, files, formData, fxRoute, notFoundResponse } from '@/server/api-fx';
import { saveProofPhotos } from '@/server/fulfilment';

export const dynamic = 'force-dynamic';

/** Record a failed delivery attempt (agent). Multipart: `reason`, `detail?`, `lat?`, `lng?`, `photos`. */
export async function POST(req: Request, rc: RouteContext<'/api/v1/shipments/[shipmentId]/fail'>) {
  const { shipmentId } = await rc.params;
  if (badId(shipmentId)) return notFoundResponse();
  const fd = await formData(req);
  if (fd instanceof Response) return fd;
  const f = failFieldsSchema.safeParse(
    Object.fromEntries([...fd].filter(([, v]) => typeof v === 'string')),
  );
  if (!f.success) return apiError(422, 'validation_error', f.error.issues[0]?.message);
  return fxRoute(async ({ deps, actor, user }) => {
    const photoKeys = await saveProofPhotos(shipmentId, files(fd, 'photos'));
    await failDelivery(deps, actor, {
      shipmentId,
      reason: [f.data.reason, f.data.detail].filter(Boolean).join(': '),
      lat: f.data.lat ?? null,
      lng: f.data.lng ?? null,
      photoKeys,
    });
    return {
      shipment: await shipmentDetail(
        deps.db,
        { userId: user.userId, roles: user.roles },
        shipmentId,
      ),
    };
  });
}
