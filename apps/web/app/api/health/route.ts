import { NextResponse } from 'next/server';
import { sql } from '@gk/db';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';

/** Liveness + DB check, used by the VPS deploy health gate and uptime monitoring. */
export async function GET() {
  const started = Date.now();
  try {
    await db().execute(sql`select 1`);
    return NextResponse.json({
      status: 'ok',
      db: 'ok',
      latencyMs: Date.now() - started,
      version: process.env.APP_VERSION ?? 'dev',
    });
  } catch {
    return NextResponse.json({ status: 'error', db: 'unreachable' }, { status: 503 });
  }
}
