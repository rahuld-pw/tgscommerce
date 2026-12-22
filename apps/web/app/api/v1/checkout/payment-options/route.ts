import { NextResponse } from 'next/server';
import { isBool, isNonNegativeInt, readSetting } from '@gk/core';
import { handleApiError } from '@/server/api';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';

/**
 * Which payment modes the shop offers (D-134), so the app can show the right choices.
 * Checkout still checks every rule on the server.
 */
export async function GET() {
  try {
    const [codEnabled, codMax, payAtStore, payAtStoreMax] = await Promise.all([
      readSetting(db(), 'cod_enabled', false, isBool),
      readSetting(db(), 'cod_max_order_paise', 300_000, isNonNegativeInt),
      readSetting(db(), 'pay_at_store_enabled', false, isBool),
      readSetting(db(), 'pay_at_store_max_paise', 500_000, isNonNegativeInt),
    ]);
    return NextResponse.json(
      {
        cod: { enabled: codEnabled, maxPaise: codMax },
        payAtStore: { enabled: payAtStore, maxPaise: payAtStoreMax },
      },
      { headers: { 'Cache-Control': 'public, max-age=60' } },
    );
  } catch (e) {
    return handleApiError(e);
  }
}
