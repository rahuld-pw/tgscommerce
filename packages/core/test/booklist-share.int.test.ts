import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { schema, sql } from '@gk/db';
import {
  booklistShare,
  isLinkPreview,
  listShareLinks,
  openBooklistShare,
  REFERRAL_CODE_RE,
  SHARE_CODE_RE,
  shareMessage,
} from '../src';
import { sid } from '@gk/seed';
import { db, handle } from './helpers';

const CLASS1 = sid('booklist:blr-north-1');
const opts = { appUrl: 'https://shop.example/', shop: 'Test Shop' };
const opens = async () =>
  Number(
    (
      (await db.execute(
        sql`select share_opens from booklists where id = ${CLASS1}`,
      )) as unknown as { share_opens: number }[]
    )[0]!.share_opens,
  );

afterAll(() => handle.close());

describe('class list share (D-169)', () => {
  it('gives a short link and a message with the items and total', async () => {
    const a = await booklistShare(db, CLASS1, opts);
    expect(a.code).toMatch(SHARE_CODE_RE);
    expect(a.url).toBe(`https://shop.example/l/${a.code}`);
    expect(a.text).toContain('*Class 1 booklist 2027-28*');
    expect(a.text).toContain('Test Shop');
    expect(a.text).toMatch(/• .+ × \d+/);
    expect(a.text).toMatch(/Required items: ₹[\d,]+/);
    expect(a.text.endsWith(a.url)).toBe(true);
    // The code is kept.
    expect((await booklistShare(db, CLASS1, opts)).code).toBe(a.code);

    // A parent's link carries their invite code.
    const uid = randomUUID();
    await db.insert(schema.profiles).values({
      id: uid,
      phone: `+9195${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`,
      fullName: 'Sharing Parent',
    });
    const mine = await booklistShare(db, CLASS1, { ...opts, userId: uid });
    const r = new URL(mine.url).searchParams.get('r');
    expect(r).toMatch(REFERRAL_CODE_RE);
    expect(mine.text).toContain(mine.url);

    // Opening counts, a link preview doesn't; unknown or bad codes resolve to nothing.
    const before = await opens();
    expect(await openBooklistShare(db, a.code.toLowerCase())).toBe(CLASS1);
    expect(await openBooklistShare(db, a.code, { count: false })).toBe(CLASS1);
    expect(await opens()).toBe(before + 1);
    expect(await openBooklistShare(db, 'ZZZZZZZ')).toBeNull();
    expect(await openBooklistShare(db, '../etc')).toBeNull();
    expect(isLinkPreview('WhatsApp/2.23.20.0 A')).toBe(true);
    expect(isLinkPreview('Mozilla/5.0 (Linux; Android 14) Chrome/120 Mobile')).toBe(false);

    const links = await listShareLinks(db, { schoolId: null, ...opts });
    const row = links.find((l) => l.booklistId === CLASS1)!;
    expect(row.url).toBe(a.url);
    expect(row.opens).toBe(before + 1);
    await expect(booklistShare(db, randomUUID(), opts)).rejects.toMatchObject({
      code: 'not_found',
    });
  });

  it('spells out at most 12 lines and counts the rest', () => {
    const lines = Array.from({ length: 15 }, (_, i) => ({
      productName: `Book ${i + 1}`,
      title: `Book ${i + 1}`,
      quantity: 1,
      optional: i >= 14,
    }));
    const text = shareMessage(
      {
        title: 'Class 3',
        schoolName: 'School',
        academicYear: '2027-28',
        grade: 3,
        requiredTotalPaise: 123_450,
        lines: lines as never,
      },
      { link: 'https://x/l/AAAAAAA', shop: 'Shop' },
    );
    expect(text.match(/^• /gm)).toHaveLength(12);
    expect(text).toContain('…and 2 more');
    expect(text).toContain('Plus 1 optional item(s)');
    expect(text).toContain('₹1,234.50');
  });
});
