import { reorderReport, toCsv } from '@gk/core';
import { apiError, handleApiError } from '@/server/api';
import { currentUser } from '@/server/auth';
import { adminContext } from '@/server/services';

export const dynamic = 'force-dynamic';

const COLUMNS = [
  'location',
  'sku_code',
  'item',
  'on_hand',
  'reserved',
  'available',
  'in_transit',
  'reorder_level',
  'suggested_qty',
] as const;

/** Reorder report across all locations (admins; reorderReport enforces it). */
export async function GET() {
  try {
    const user = await currentUser();
    if (!user) return apiError(401, 'unauthenticated');
    const rows = await reorderReport(await adminContext(user));
    const csv = toCsv(
      COLUMNS,
      rows.map((r) => ({
        location: r.locationCode,
        sku_code: r.skuCode,
        item:
          r.title && r.title !== r.productName ? `${r.productName} – ${r.title}` : r.productName,
        on_hand: r.onHand,
        reserved: r.reserved,
        available: r.available,
        in_transit: r.inTransitIn,
        reorder_level: r.reorderLevel,
        suggested_qty: r.suggestedQty,
      })),
    );
    const date = new Date().toISOString().slice(0, 10);
    return new Response(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="gurukulam-reorder-${date}.csv"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (e) {
    return handleApiError(e);
  }
}
