import { handleApiError, publicJson } from '@/server/api';
import { currentSeason } from '@/server/season';

export const dynamic = 'force-dynamic';

/** Countdown banner (D-191). */
export async function GET() {
  try {
    return publicJson({ season: await currentSeason() }, 60);
  } catch (e) {
    return handleApiError(e);
  }
}
