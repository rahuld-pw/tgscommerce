import { type Executor, sql } from '@gk/db';

export interface SitemapEntry {
  /** Site path, e.g. `/p/ncert-maths-6`. */
  path: string;
  lastModified: string;
  kind: 'product' | 'kit' | 'category' | 'school' | 'booklist';
}

/**
 * Public pages for `sitemap.xml` (D-137): active products and kits, active categories and
 * schools, and published booklists, each with its last change. Capped at 45 000 rows (one
 * sitemap file holds 50 000).
 */
export async function sitemapEntries(db: Executor): Promise<SitemapEntry[]> {
  const rows = (await db.execute(sql`
    select kind, path, last_modified from (
      select case when p.type = 'kit' then 'kit' else 'product' end as kind,
             case when p.type = 'kit' then '/kits/' else '/p/' end || p.slug as path,
             p.updated_at as last_modified, 1 as ord
        from products p where p.status = 'active' and not p.kit_only
      union all
      select 'category', '/c/' || c.slug, c.updated_at, 0
        from categories c where c.active
      union all
      select 'school', '/schools/' || s.slug, s.updated_at, 0
        from schools s where s.active
      union all
      select 'booklist', '/booklists/' || b.id, b.updated_at, 2
        from booklists b join schools s on s.id = b.school_id
       where b.status = 'published' and s.active
    ) x
    order by ord, path
    limit 45000`)) as unknown as {
    kind: SitemapEntry['kind'];
    path: string;
    last_modified: Date | string;
  }[];
  return rows.map((r) => ({
    kind: r.kind,
    path: r.path,
    lastModified: new Date(r.last_modified).toISOString(),
  }));
}
