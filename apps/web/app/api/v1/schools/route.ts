import { listSchools } from '@gk/core';
import { handleApiError, publicJson } from '@/server/api';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    return publicJson({ schools: await listSchools(db()) }, 300);
  } catch (e) {
    return handleApiError(e);
  }
}
