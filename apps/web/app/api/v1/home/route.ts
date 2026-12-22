import { homeQuerySchema } from '@gk/validators';
import { handleApiError, parseQuery, publicJson } from '@/server/api';
import { cachedHomeMarketing } from '@/server/marketing';

export const dynamic = 'force-dynamic';

/** Hero slides and promoted products for the app's home screen (D-139). */
export async function GET(req: Request) {
  const q = parseQuery(new URL(req.url), homeQuerySchema);
  if (q instanceof Response) return q;
  try {
    const { slides, sponsored } = await cachedHomeMarketing(q.pincode ?? null);
    return publicJson({
      slides: slides.map((s) => ({
        ...s,
        offer: s.offer
          ? { label: s.offer.label, endsAt: s.offer.endsAt?.toISOString() ?? null }
          : null,
      })),
      promoted: sponsored,
    });
  } catch (e) {
    return handleApiError(e);
  }
}
