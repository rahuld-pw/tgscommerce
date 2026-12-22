import { type NextRequest, NextResponse } from 'next/server';
import { currentUser } from '@/server/auth';
import { setReferralCookie } from '@/server/referral';

/**
 * Invite link shared in school WhatsApp groups (D-131): remember the code, then send the
 * visitor to sign up (or to the shop when they are already signed in).
 */
export async function GET(req: NextRequest, ctx: RouteContext<'/r/[code]'>) {
  const { code } = await ctx.params;
  const valid = await setReferralCookie(code);
  const user = await currentUser();
  // `to` (a page of this shop) lets a shared list open straight away; else sign up.
  const want = req.nextUrl.searchParams.get('to');
  const safe = want && /^\/(?![/\\])[^\s]*$/.test(want) ? want : null;
  const to = new URL(safe ?? (valid && !user ? '/signup?invited=1' : '/'), req.url);
  return NextResponse.redirect(to, 303);
}
