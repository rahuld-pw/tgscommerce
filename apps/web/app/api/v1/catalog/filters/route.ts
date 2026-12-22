import { handleApiError, publicJson } from '@/server/api';
import { catalogFacets } from '@/server/categories';

export const dynamic = 'force-dynamic';

/** Board, stream, subject, medium, publisher and section filter values in use (D-123). */
export async function GET() {
  try {
    return publicJson({ facets: await catalogFacets() }, 300);
  } catch (e) {
    return handleApiError(e);
  }
}
