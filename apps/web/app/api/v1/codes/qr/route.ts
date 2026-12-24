import QRCode from 'qrcode';
import { codeQrPayload } from '@gk/core';
import { db } from '@/server/db';
import { env } from '@/server/env';

export const dynamic = 'force-dynamic';

/**
 * The QR image in pickup and delivery code emails (D-183). The signed token names the shipment,
 * not the code; nothing is returned once the code is used, expired or the parcel is not ready.
 */
export async function GET(req: Request) {
  const t = new URL(req.url).searchParams.get('t') ?? '';
  const payload = t ? await codeQrPayload(db(), env().CODE_PEPPER, t) : null;
  if (!payload)
    return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  const png = await QRCode.toBuffer(payload, { type: 'png', width: 400, margin: 2 });
  return new Response(new Uint8Array(png), {
    headers: {
      'Content-Type': 'image/png',
      'Cache-Control': 'private, no-store',
      'Referrer-Policy': 'no-referrer',
    },
  });
}
