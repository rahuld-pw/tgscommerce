import { purchaseOrderDetail } from '@gk/core';
import { renderItemListPdf } from '@gk/documents';
import { format, t } from '@/lib/i18n';
import { uuidSchema } from '@gk/validators';
import { apiError, handleApiError, requireApiUser } from '@/server/api';
import { adminContext } from '@/server/services';

export const dynamic = 'force-dynamic';

const P = t.purchaseOrders;

/** The purchase order as a PDF to send to the supplier (D-178). */
export async function GET(
  _req: Request,
  ctx: RouteContext<'/store/[loc]/purchase-orders/[id]/pdf'>,
) {
  try {
    const user = await requireApiUser();
    if (user instanceof Response) return user;
    const { id } = await ctx.params;
    if (!uuidSchema.safeParse(id).success) return apiError(404, 'not_found');
    const po = await purchaseOrderDetail(await adminContext(user), id);
    const date = new Date(po.sentAt ?? po.createdAt).toLocaleDateString('en-IN', {
      timeZone: 'Asia/Kolkata',
    });
    const bytes = await renderItemListPdf({
      title: P.pdfTitle,
      number: po.poNo,
      date,
      meta: po.expectedOn ? [format(P.pdfExpected, { date: po.expectedOn })] : [],
      fromLabel: P.pdfFrom,
      toLabel: P.pdfTo,
      from: {
        name: po.location.name,
        lines: [
          po.location.address,
          `${po.location.city}, ${po.location.state} ${po.location.pincode}`,
        ],
        gstin: po.location.gstin,
        phone: po.location.phone,
      },
      to: {
        name: po.supplierName,
        lines: [po.supplierEmail, po.supplierPhone].filter((s): s is string => !!s),
        gstin: po.supplierGstin,
      },
      lines: po.items.map((i) => ({
        code: i.skuCode,
        title: i.title,
        quantity: i.quantity,
        unitPaise: i.unitCostPaise,
        totalPaise: i.unitCostPaise * i.quantity,
      })),
      unitLabel: P.pdfUnit,
      totalLabel: P.pdfTotal,
      totalPaise: po.totalPaise,
      notes: [format(P.pdfNote, { no: po.poNo }), po.notes].filter(Boolean),
    });
    return new Response(Buffer.from(bytes), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="${po.poNo}.pdf"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (e) {
    return handleApiError(e);
  }
}
