import { handleApiError, publicJson } from '@/server/api';
import { siteBrand } from '@/server/brand';
import { env } from '@/server/env';

export const dynamic = 'force-dynamic';

/** Shop name and logo for the app (D-122). The logo URL is absolute and content-hashed. */
export async function GET() {
  try {
    const b = await siteBrand();
    const base = env().APP_URL.replace(/\/$/, '');
    return publicJson(
      { shopName: b.name, showName: b.showName, logoUrl: b.logoUrl ? `${base}${b.logoUrl}` : null },
      60,
    );
  } catch (e) {
    return handleApiError(e);
  }
}
