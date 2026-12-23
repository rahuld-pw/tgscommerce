import { NextResponse } from 'next/server';
import { childBooklists } from '@gk/core';
import { handleApiError, requireApiUser } from '@/server/api';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';

const brief = (b: { id: string; title: string } | null) =>
  b ? { id: b.id, title: b.title } : null;

/** Each child's list for this class and the next (D-154). */
export async function GET() {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  try {
    const lists = await childBooklists(db(), user.userId);
    return NextResponse.json(
      {
        lists: lists.map((l) => ({
          childId: l.childId,
          current: brief(l.current),
          next: brief(l.next),
        })),
      },
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (e) {
    return handleApiError(e);
  }
}
