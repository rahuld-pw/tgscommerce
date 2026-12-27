import { NextResponse } from 'next/server';
import { loyaltySummary, myBirthdayTreats } from '@gk/core';
import { handleApiError, requireApiUser } from '@/server/api';
import { db } from '@/server/db';
import { env } from '@/server/env';

export const dynamic = 'force-dynamic';

/** Points, coupons from points, history and the invite link (D-131). */
export async function GET() {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  try {
    const [r, birthdayTreats] = await Promise.all([
      loyaltySummary(db(), user.userId),
      myBirthdayTreats(db(), user.userId),
    ]);
    return NextResponse.json({
      rewards: { ...r, birthdayTreats, referralUrl: `${env().APP_URL}/r/${r.referralCode}` },
    });
  } catch (e) {
    return handleApiError(e);
  }
}
