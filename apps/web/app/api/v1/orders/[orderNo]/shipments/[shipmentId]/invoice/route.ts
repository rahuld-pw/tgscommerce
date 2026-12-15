import { invoiceDocument } from '@gk/core';
import { renderInvoicePdf } from '@gk/documents';
import { uuidSchema } from '@gk/validators';
import { apiError, handleApiError, requireApiUser } from '@/server/api';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';

/**
 * GST invoice for one shipment, rendered from the stored snapshot (same bytes every time, so it
 * needs no file storage). The customer and staff of the shipment's store can open it (RLS).
 */
export async function GET(
  _req: Request,
  ctx: RouteContext<'/api/v1/orders/[orderNo]/shipments/[shipmentId]/invoice'>,
) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  const { orderNo, shipmentId } = await ctx.params;
  if (!uuidSchema.safeParse(shipmentId).success) return apiError(404, 'not_found');
  try {
    const doc = await invoiceDocument(db(), user.userId, shipmentId);
    if (doc.orderNo !== orderNo) return apiError(404, 'not_found');
    const pdf = await renderInvoicePdf(doc);
    return new Response(Buffer.from(pdf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="invoice-${doc.invoiceNo.replace(/\//g, '-')}.pdf"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (e) {
    return handleApiError(e);
  }
}
