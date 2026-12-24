import { handleApiError, publicJson } from '@/server/api';
import { classesReady } from '@/server/classes';

export const dynamic = 'force-dynamic';

/** Class level names for the app (D-186); hidden levels keep their names for old data. */
export async function GET() {
  try {
    const levels = await classesReady();
    return publicJson({ levels }, 60);
  } catch (e) {
    return handleApiError(e);
  }
}
