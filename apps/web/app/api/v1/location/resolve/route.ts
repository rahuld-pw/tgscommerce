import { NextResponse } from 'next/server';
import { resolveLocationFromPincode, resolveLocationFromPoint } from '@gk/core';
import { rateLimit } from '@gk/db';
import { locationResolveSchema } from '@gk/validators';
import { apiError, handleApiError, parseJson } from '@/server/api';
import { clientInfo } from '@/server/auth';
import { db } from '@/server/db';
import { setLocationCookie } from '@/server/location';
import { geo } from '@/server/services';

export const dynamic = 'force-dynamic';

/**
 * Resolve the shopper's location from device coordinates or a typed pincode, and remember it
 * (cookie for web; mobile stores the returned pincode itself). Reverse geocoding is rate-limited
 * per IP because providers are metered / have usage policies.
 */
export async function POST(req: Request) {
  try {
    const body = await parseJson(req, locationResolveSchema);
    if (body instanceof Response) return body;
    let resolved;
    if ('pincode' in body) {
      resolved = await resolveLocationFromPincode(db(), body.pincode);
      if (!resolved) return apiError(404, 'unknown_pincode', 'We do not know this pincode yet');
    } else {
      const { ip } = await clientInfo();
      const rl = await rateLimit(db(), `geo:ip:${ip ?? 'unknown'}`, 30, 3600);
      if (!rl.allowed)
        return apiError(429, 'rate_limited', undefined, { 'Retry-After': String(rl.retryAfter) });
      resolved = await resolveLocationFromPoint(db(), await geo(), body);
      if (!resolved)
        return apiError(
          404,
          'location_not_found',
          'Could not find a pincode near you. Please enter it.',
        );
    }
    await setLocationCookie(resolved.pincode, resolved.source);
    return NextResponse.json({ location: resolved });
  } catch (e) {
    return handleApiError(e);
  }
}
