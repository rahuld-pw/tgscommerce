import { type NextRequest, NextResponse } from 'next/server';
import { isLinkPreview, openBooklistShare, validInvite } from '@gk/core';
import { db } from '@/server/db';
import { setReferralCookie } from '@/server/referral';

/**
 * Short link for a class list shared on WhatsApp (D-169): `/l/<code>[?r=<invite>]`. Remembers
 * the invite code, counts the open (not link previews) and opens the list with the one-tap
 * "add everything" banner.
 */
export async function GET(req: NextRequest, ctx: RouteContext<'/l/[code]'>) {
  const { code } = await ctx.params;
  const preview = isLinkPreview(req.headers.get('user-agent'));
  const id = await openBooklistShare(db(), code, { count: !preview });
  const r = req.nextUrl.searchParams.get('r');
  if (id && !preview && validInvite(r)) await setReferralCookie(r);
  const to = new URL(id ? `/booklists/${id}?shared=1` : '/booklists', req.url);
  return NextResponse.redirect(to, 303);
}
