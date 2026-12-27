import { type NextRequest, NextResponse } from 'next/server';
import { deviceOf, isBotAgent, recordFunnelStep } from '@gk/core';
import { rateLimit } from '@gk/db';
import { funnelEventInputSchema } from '@gk/validators';
import { currentUser } from '@/server/auth';
import { clientIpFromHeaders } from '@gk/auth';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';

/**
 * Funnel beacon (D-192): the shop and the app report visit / product / cart / checkout / paid.
 * Always 204 so the beacon never retries; bots, bad input and floods are dropped silently.
 */
export async function POST(req: NextRequest) {
  const ua = req.headers.get('user-agent');
  const parsed = funnelEventInputSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success || isBotAgent(ua)) return new NextResponse(null, { status: 204 });
  const ip = clientIpFromHeaders(req.headers) ?? 'unknown';
  if (!(await rateLimit(db(), `funnel:${ip}`, 120, 600)).allowed)
    return new NextResponse(null, { status: 204 });
  const user = await currentUser().catch(() => null);
  await recordFunnelStep(db(), {
    sessionId: parsed.data.sessionId,
    step: parsed.data.step,
    device: parsed.data.app ? 'app' : deviceOf(ua),
    userId: user?.userId,
  }).catch(() => false);
  return new NextResponse(null, { status: 204 });
}
