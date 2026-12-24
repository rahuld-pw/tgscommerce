import { myBulkQuote } from '@gk/core';
import { renderItemListPdf } from '@gk/documents';
import { uuidSchema } from '@gk/validators';
import { format, t } from '@/lib/i18n';
import { apiError, handleApiError, requireApiUser } from '@/server/api';
import { db } from '@/server/db';
import { legalDetails } from '@/server/legal';

export const dynamic = 'force-dynamic';
const B = t.bulk;

/** The quote as a PDF the institution can file or forward for approval (D-180). */
export async function GET(_req: Request, ctx: RouteContext<'/account/bulk/[id]/pdf'>) {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  const { id } = await ctx.params;
  if (!uuidSchema.safeParse(id).success) return apiError(404, 'not_found');
  try {
    const q = await myBulkQuote(db(), user.userId, id);
    if (!q.totals) return apiError(404, 'not_found');
    const legal = await legalDetails();
    const bytes = await renderItemListPdf({
      title: B.pdfTitle,
      number: q.quoteNo,
      date: new Date(q.quotedAt ?? q.createdAt).toLocaleDateString('en-IN', {
        timeZone: 'Asia/Kolkata',
      }),
      meta: q.validUntil ? [format(B.pdfValid, { date: q.validUntil })] : [],
      fromLabel: B.pdfFrom,
      toLabel: B.pdfTo,
      from: {
        name: legal.entity,
        lines: [legal.address, legal.city, legal.email, legal.phone],
      },
      to: {
        name: q.institutionName,
        lines: [q.contactName, q.phone, q.email].filter((s): s is string => !!s),
        gstin: q.gstin,
      },
      lines: q.lines.map((l) => ({
        code: l.skuCode,
        title: `${l.productName} — ${l.title}`,
        quantity: l.quantity,
        unitPaise: l.unitPricePaise ?? 0,
        totalPaise: l.lineTotalPaise ?? 0,
      })),
      unitLabel: B.pdfUnit,
      totalLabel: B.pdfTotal,
      totalPaise: q.totals.totalPaise,
      notes: [B.pdfNote, q.adminNote].filter(Boolean),
    });
    return new Response(Buffer.from(bytes), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="${q.quoteNo}.pdf"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (e) {
    return handleApiError(e);
  }
}
