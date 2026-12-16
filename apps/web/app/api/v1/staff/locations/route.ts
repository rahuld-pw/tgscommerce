import { inventoryLocations } from '@gk/core';
import { fxRoute } from '@/server/api-fx';

export const dynamic = 'force-dynamic';

/** Locations the signed-in staff member works at (all active ones for admins). */
export async function GET() {
  return fxRoute(async ({ ctx }) => ({ locations: await inventoryLocations(await ctx()) }));
}
