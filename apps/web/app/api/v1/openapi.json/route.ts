import { NextResponse } from 'next/server';
import { buildOpenApi } from '@gk/validators/openapi';
import '@/server/api-contract';

export const dynamic = 'force-static';

export function GET() {
  return NextResponse.json(buildOpenApi());
}
