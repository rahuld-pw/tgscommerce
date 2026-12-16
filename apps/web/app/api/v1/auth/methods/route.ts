import { NextResponse } from 'next/server';
import { env } from '@/server/env';

export const dynamic = 'force-dynamic';

/** Login methods for customers (staff can always use email codes or a password). */
export function GET() {
  return NextResponse.json({ customer: env().CUSTOMER_LOGIN });
}
