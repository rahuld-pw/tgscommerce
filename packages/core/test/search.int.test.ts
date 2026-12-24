import { afterAll, describe, expect, it } from 'vitest';
import { sql } from '@gk/db';
import {
  deleteSearchSynonym,
  listProducts,
  logSearch,
  saveSearchSynonym,
  searchGaps,
  searchReport,
  smartSearch,
} from '../src';
import { actor, db, handle } from './helpers';

afterAll(() => handle.close());

const names = async (q: string) =>
  (await listProducts(db, { q, pageSize: 60 })).items.map((i) => i.name);

describe('smart search (D-176)', () => {
  it('finds what parents type: classes, short words, typos', async () => {
    const m5 = await names('class 5 maths');
    expect(m5[0]).toBe('Mathematics Textbook – Class 5 (CBSE)');
    expect(m5).not.toContain('Mathematics Textbook – Class 1 (CBSE)');

    expect(await names('5th std english')).toContain('English Textbook – Class 5 (CBSE)');
    expect(await names('rubber')).toContain('Dust-free Eraser (pack of 5)');

    const typo = await listProducts(db, { q: 'mathmatics' });
    expect(typo.items.map((i) => i.name)).toContain('Mathematics Textbook – Class 8 (CBSE)');
    expect(typo.searchNote).toMatchObject({ corrected: 'mathematics', loose: false });

    // "class 8" alone lists the class; an extra word nothing has falls back to close matches.
    expect(await names('class 8')).toContain('Science Textbook – Class 8 (CBSE)');
    const loose = await smartSearch(db, 'science purple');
    expect(loose.note.loose).toBe(true);
    expect(loose.hits.length).toBeGreaterThan(0);
  });

  it('puts an exact SKU code first', async () => {
    const [k] = (await db.execute(sql`
      select s.sku_code, p.id from skus s join products p on p.id = s.product_id
       where p.status = 'active' order by s.sku_code limit 1`)) as unknown as {
      sku_code: string;
      id: string;
    }[];
    const r = await smartSearch(db, k!.sku_code);
    expect(r.hits[0]!.productId).toBe(k!.id);
  });

  it('admins add search words, and the log shows searches that found nothing', async () => {
    const admin = await actor('admin@gurukulam.test');
    expect(await names('scrapbook')).toEqual([]);
    const { id } = await saveSearchSynonym(admin, {
      term: 'Scrapbook',
      synonyms: 'unruled notebook',
    });
    expect(await names('scrapbook')).toContain('Unruled Notebook');
    await deleteSearchSynonym(admin, id);

    await logSearch(db, 'Glitter  Pens', 0);
    await logSearch(db, 'glitter pens', 0);
    await logSearch(db, 'call 9876543210', 0); // looks like a phone number: not kept
    const r = await searchReport(admin, { days: 7 });
    expect(r.nothing.find((x) => x.query === 'glitter pens')).toMatchObject({ zeroResults: 2 });
    expect(r.top.some((x) => x.query.includes('9876543210'))).toBe(false);
    const gaps = await searchGaps(admin);
    expect(gaps.examples).toContain('glitter pens');
    await logSearch(db, 'glitter pens', 3); // found something now: no longer a gap
    expect((await searchGaps(admin)).examples).not.toContain('glitter pens');

    const staff = await actor('staff.gk-blr-n@gurukulam.test');
    await expect(searchReport(staff)).rejects.toThrow();
  });
});
