import { openState, publicStores } from '@gk/core';
import { handleApiError, publicJson } from '@/server/api';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';

/** Stores with hours and open-now (D-188). */
export async function GET() {
  try {
    const now = new Date();
    const stores = await publicStores(db());
    return publicJson(
      {
        stores: stores.map((s) => ({
          ...s,
          open: openState(Object.fromEntries(s.hours.map((h) => [h.day, h.ranges])), now),
        })),
      },
      60,
    );
  } catch (e) {
    return handleApiError(e);
  }
}
