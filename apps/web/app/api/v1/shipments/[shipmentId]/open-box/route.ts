import { invalid, recordOpenBox, shipmentDetail } from '@gk/core';
import { openBoxResultsSchema } from '@gk/validators';
import { apiError } from '@/server/api';
import { badId, files, formData, fxRoute, notFoundResponse } from '@/server/api-fx';
import { saveProofPhotos } from '@/server/fulfilment';

export const dynamic = 'force-dynamic';

/**
 * Open-box checklist (agent). Multipart: `results` = JSON
 * `[{shipmentItemId, ok, reason?}]`; each rejected item needs a photo in `photo.<shipmentItemId>`.
 */
export async function POST(
  req: Request,
  rc: RouteContext<'/api/v1/shipments/[shipmentId]/open-box'>,
) {
  const { shipmentId } = await rc.params;
  if (badId(shipmentId)) return notFoundResponse();
  const fd = await formData(req);
  if (fd instanceof Response) return fd;
  let raw: unknown;
  try {
    raw = JSON.parse(String(fd.get('results') ?? ''));
  } catch {
    return apiError(422, 'validation_error', 'results: send a JSON array');
  }
  const parsed = openBoxResultsSchema.safeParse(raw);
  if (!parsed.success) return apiError(422, 'validation_error', parsed.error.issues[0]?.message);
  return fxRoute(async ({ deps, actor, user }) => {
    const results = [];
    for (const r of parsed.data) {
      const photos = r.ok ? [] : files(fd, `photo.${r.shipmentItemId}`);
      if (!r.ok && !photos.length) throw invalid('add a photo for each rejected item');
      const [photoKey] = r.ok ? [] : await saveProofPhotos(shipmentId, photos.slice(0, 1));
      results.push({
        shipmentItemId: r.shipmentItemId,
        ok: r.ok,
        reason: r.ok ? null : (r.reason ?? null),
        photoKey: photoKey ?? null,
      });
    }
    await recordOpenBox(deps, actor, { shipmentId, results });
    return {
      shipment: await shipmentDetail(
        deps.db,
        { userId: user.userId, roles: user.roles },
        shipmentId,
      ),
    };
  });
}
