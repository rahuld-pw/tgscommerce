import { gstCsv, gstReturn, type GstSection } from '@gk/core';
import { apiError, handleApiError } from '@/server/api';
import { currentUser } from '@/server/auth';
import { readGstParams } from '@/server/gst';
import { adminContext } from '@/server/services';

export const dynamic = 'force-dynamic';
const SECTIONS: GstSection[] = ['b2b', 'b2cs', 'b2cl', 'hsn', 'docs'];

/** One GSTR-1 table as CSV (`?month=YYYY-MM&gstin=…&section=b2cs|b2cl|hsn|docs`; `reports.read`). */
export async function GET(req: Request) {
  try {
    const user = await currentUser();
    if (!user) return apiError(401, 'unauthenticated');
    const sp = Object.fromEntries(new URL(req.url).searchParams);
    const section = SECTIONS.find((s) => s === sp.section);
    if (!section) return apiError(400, 'invalid_input', 'choose a section');
    const r = await gstReturn(await adminContext(user), readGstParams(sp));
    const name = `gstr1-${section}-${r.gstin}-${r.month}`;
    return new Response(gstCsv(r, section), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${name}.csv"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (e) {
    return handleApiError(e);
  }
}
