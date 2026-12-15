import 'server-only';
import { NextResponse } from 'next/server';
import { requestPincode } from './location';
import { publicJson } from './api';

/**
 * Location-dependent catalogue responses: cacheable by a CDN only when the pincode is in the URL;
 * when it came from the cookie/default address the response is private.
 */
export async function locationAware(url: URL) {
  const fromQuery = url.searchParams.has('pincode');
  const pincode = await requestPincode(url);
  return {
    pincode,
    respond: (data: unknown) =>
      fromQuery || !pincode
        ? publicJson(data)
        : NextResponse.json(data, { headers: { 'Cache-Control': 'private, no-store' } }),
  };
}
