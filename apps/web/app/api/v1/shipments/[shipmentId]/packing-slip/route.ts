import { packingSlipDocument } from '@gk/core';
import { renderPackingSlipPdf } from '@gk/documents';
import { uuidSchema } from '@gk/validators';
import { apiError, handleApiError, requireApiUser } from '@/server/api';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';

/** Packing slip (PDF) for staff of the shipment's store and admins. */
export async function GET(
  _req: Request,
  ctx: RouteContext<'/api/v1/shipments/[shipmentId]/packing-slip'>,
) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  const { shipmentId } = await ctx.params;
  if (!uuidSchema.safeParse(shipmentId).success) return apiError(404, 'not_found');
  try {
    const slip = await packingSlipDocument(
      db(),
      { userId: user.userId, roles: user.roles },
      shipmentId,
    );
    const pdf = await renderPackingSlipPdf(slip);
    return new Response(Buffer.from(pdf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="packing-${slip.shipmentNo}.pdf"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (e) {
    return handleApiError(e);
  }
}
