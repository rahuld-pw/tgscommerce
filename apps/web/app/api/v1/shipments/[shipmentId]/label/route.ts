import { courierLabel } from '@gk/core';
import { uuidSchema } from '@gk/validators';
import { apiError, handleApiError, requireApiUser } from '@/server/api';
import { fulfilmentActor, fulfilmentDeps } from '@/server/fulfilment';

export const dynamic = 'force-dynamic';

/** Courier shipping label (PDF from the provider) for staff of the shipment's store and admins. */
export async function GET(
  _req: Request,
  ctx: RouteContext<'/api/v1/shipments/[shipmentId]/label'>,
) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  const { shipmentId } = await ctx.params;
  if (!uuidSchema.safeParse(shipmentId).success) return apiError(404, 'not_found');
  try {
    const { pdf, awb } = await courierLabel(await fulfilmentDeps(), await fulfilmentActor(user), {
      shipmentId,
    });
    return new Response(Buffer.from(pdf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="label-${awb}.pdf"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (e) {
    return handleApiError(e);
  }
}
