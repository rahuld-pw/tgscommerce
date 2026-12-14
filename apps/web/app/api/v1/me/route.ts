import { NextResponse } from 'next/server';
import { requireApiUser } from '@/server/api';

export const dynamic = 'force-dynamic';

export async function GET() {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  return NextResponse.json({ user });
}
