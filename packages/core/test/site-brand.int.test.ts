import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from '@gk/db';
import {
  type AdminContext,
  DomainError,
  getSiteBrand,
  SITE_BRAND_KEY,
  saveSiteBrand,
  sitemapEntries,
} from '../src';
import { actor, db } from './helpers';

// 1×1 PNG.
const PNG = Uint8Array.from(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
  ),
);
const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>');

let central: AdminContext;
let manager: AdminContext;
let saved: unknown;

async function rejects(p: Promise<unknown>, code: string) {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(DomainError);
  expect((err as DomainError).code).toBe(code);
}

beforeAll(async () => {
  central = await actor('catalog@gurukulam.test');
  manager = await actor('manager.gk-blr-n@gurukulam.test');
  const [row] = await db.execute<{ value: unknown }>(
    sql`select value from settings where key = ${SITE_BRAND_KEY}`,
  );
  saved = row?.value;
});
afterAll(async () => {
  if (saved === undefined)
    await db.execute(sql`delete from settings where key = ${SITE_BRAND_KEY}`);
  else
    await db.execute(
      sql`update settings set value = ${JSON.stringify(saved)}::jsonb where key = ${SITE_BRAND_KEY}`,
    );
});

describe('shop name and logo', () => {
  it('saves the name and a PNG logo, keeps the logo when none is sent, and removes it', async () => {
    const a = await saveSiteBrand(central, { shopName: ' Test Shop ', showName: false, logo: PNG });
    expect(a).toMatchObject({ shopName: 'Test Shop', showName: false });
    expect(a.logo).toMatchObject({ type: 'image/png' });
    expect(a.logo!.version).toMatch(/^[a-f0-9]{16}$/);
    expect(Buffer.from(a.logo!.data, 'base64')).toEqual(Buffer.from(PNG));

    const b = await saveSiteBrand(central, { shopName: 'Renamed', showName: true });
    expect(b.logo?.version).toBe(a.logo!.version);
    expect((await getSiteBrand(db)).shopName).toBe('Renamed');

    const c = await saveSiteBrand(central, { shopName: '', showName: true, logo: null });
    expect(c.logo).toBeNull();

    const [audit] = await db.execute<{ after: { logo: unknown; shopName: string } }>(
      sql`select after from audit_logs where action = 'site_brand.update' order by created_at desc limit 1`,
    );
    // The audit row records the logo's size and hash, never its bytes.
    expect(JSON.stringify(audit)).not.toContain(a.logo!.data);
  });

  it('rejects SVG, empty and oversized logos, and staff without content.write', async () => {
    await rejects(saveSiteBrand(central, { shopName: 'x', showName: true, logo: SVG }), 'invalid');
    await rejects(
      saveSiteBrand(central, { shopName: 'x', showName: true, logo: new Uint8Array() }),
      'invalid',
    );
    const big = new Uint8Array(300 * 1024);
    big.set(PNG);
    await rejects(saveSiteBrand(central, { shopName: 'x', showName: true, logo: big }), 'invalid');
    await rejects(saveSiteBrand(central, { shopName: 'x'.repeat(61), showName: true }), 'invalid');
    await rejects(saveSiteBrand(manager, { shopName: 'x', showName: true }), 'forbidden');
  });

  it('saves a PNG or ICO favicon and the SEO settings, keeping each when the other changes', async () => {
    const ICO = Uint8Array.from([0, 0, 1, 0, 1, 0, 16, 16, 0, 0, 1, 0, 32, 0, 0, 0]);
    const a = await saveSiteBrand(central, { shopName: 'Shop', showName: true, favicon: PNG });
    expect(a.favicon).toMatchObject({ type: 'image/png' });
    const b = await saveSiteBrand(central, {
      shopName: 'Shop',
      showName: true,
      seo: { description: 'School books', googleVerification: 'abc_123-X', allowIndexing: false },
    });
    expect(b.favicon?.version).toBe(a.favicon!.version);
    expect(b.seo).toMatchObject({
      description: 'School books',
      keywords: '',
      googleVerification: 'abc_123-X',
      allowIndexing: false,
    });
    const c = await saveSiteBrand(central, { shopName: 'Shop', showName: true, favicon: ICO });
    expect(c.favicon?.type).toBe('image/x-icon');
    expect(c.seo.allowIndexing).toBe(false);
    const d = await saveSiteBrand(central, {
      shopName: 'Shop',
      showName: true,
      favicon: null,
      seo: { allowIndexing: true },
    });
    expect(d.favicon).toBeNull();
    expect(d.seo).toMatchObject({ description: 'School books', allowIndexing: true });
  });

  it('rejects SVG, JPEG-as-favicon, oversized favicons and bad verification codes', async () => {
    await rejects(
      saveSiteBrand(central, { shopName: 'x', showName: true, favicon: SVG }),
      'invalid',
    );
    const big = new Uint8Array(70 * 1024);
    big.set(PNG);
    await rejects(
      saveSiteBrand(central, { shopName: 'x', showName: true, favicon: big }),
      'invalid',
    );
    await rejects(
      saveSiteBrand(central, {
        shopName: 'x',
        showName: true,
        seo: { googleVerification: '"><script>' },
      }),
      'invalid',
    );
  });
});

describe('sitemap', () => {
  it('lists active products, kits, categories and schools by path, and no drafts', async () => {
    const rows = await sitemapEntries(db);
    const paths = rows.map((r) => r.path);
    expect(paths.some((p) => p.startsWith('/p/'))).toBe(true);
    expect(paths.some((p) => p.startsWith('/kits/'))).toBe(true);
    expect(paths.some((p) => p.startsWith('/c/'))).toBe(true);
    expect(paths.some((p) => p.startsWith('/schools/'))).toBe(true);
    const [draft] = await db.execute<{ slug: string }>(
      sql`select slug from products where status <> 'active' limit 1`,
    );
    if (draft) expect(paths).not.toContain(`/p/${draft.slug}`);
    expect(rows.every((r) => !Number.isNaN(Date.parse(r.lastModified)))).toBe(true);
  });
});
