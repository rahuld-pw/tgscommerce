import { NextResponse } from 'next/server';
import { customerLogin } from '@/server/services';

export const dynamic = 'force-dynamic';

/**
 * Login methods for customers (staff can always use email codes or a password). Phone codes
 * are left out until SMS is linked (D-166).
 */
export async function GET() {
  return NextResponse.json({ customer: await customerLogin() });
}
