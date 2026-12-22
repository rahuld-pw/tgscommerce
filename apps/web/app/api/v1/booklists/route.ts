import { publishedBooklists } from '@gk/core';
import { booklistListQuerySchema } from '@gk/validators';
import { sql } from '@gk/db';
import { handleApiError, parseQuery, publicJson } from '@/server/api';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';

/** Published school booklists (D-128), optionally for one school (`?school=<slug>`). */
export async function GET(req: Request) {
  const q = parseQuery(new URL(req.url), booklistListQuerySchema);
  if (q instanceof Response) return q;
  try {
    let schoolId: string | null = null;
    if (q.school) {
      const rows = (await db().execute(
        sql`select id from schools where slug = ${q.school} and active`,
      )) as unknown as { id: string }[];
      if (!rows[0]) return publicJson({ booklists: [] });
      schoolId = rows[0].id;
    }
    return publicJson({ booklists: await publishedBooklists(db(), { schoolId }) });
  } catch (e) {
    return handleApiError(e);
  }
}
