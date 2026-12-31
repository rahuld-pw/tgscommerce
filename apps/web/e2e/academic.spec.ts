import { expect, test } from '@playwright/test';
import { createDb, sql } from '@gk/db';
import { staffLogin } from './helpers';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

// Catalogue lists, book details and packed kits (D-123, D-124).

test('shoppers filter by stream and see book details', async ({ page, isMobile }) => {
  await page.goto('/c/textbooks');
  const filters = page.getByTestId('filters');
  if (isMobile) await page.getByRole('button', { name: /^Filters/ }).click();
  await filters.getByLabel('Stream').selectOption('science-pcm');
  await filters.getByRole('button', { name: 'Show results' }).click();
  await expect(page).toHaveURL(/stream=science-pcm/);
  await expect(page.getByText('Stream: Science (PCM)')).toBeVisible();
  const card = page.getByRole('link', { name: /Physics Part I – Class 11/ }).first();
  await expect(card).toBeVisible();
  await expect(page.getByText(/Financial Accounting/)).toHaveCount(0);

  await page.goto('/p/book-physics-11');
  const facts = page.getByTestId('product-facts');
  await expect(facts).toContainText('NCERT');
  await expect(facts).toContainText('9788174505088');
  await expect(facts).toContainText('Science (PCM)');
  // A tag links to a filtered search.
  await facts.getByRole('link', { name: 'Science (PCB)' }).click();
  await expect(page).toHaveURL(/\/search\?stream=science-pcb/);
  await expect(page.getByRole('link', { name: /Physics Part I – Class 11/ }).first()).toBeVisible();
});

test('a packed kit lists what is inside and has no item checklist', async ({ page }) => {
  await page.goto('/kits/kit-blr-north-11-pcm-lab');
  const packed = page.getByTestId('kit-packed');
  await expect(packed).toContainText('Comes ready-packed');
  await expect(packed).toContainText('Scientific calculator');
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await expect(page.getByTestId('product-facts')).toContainText(/Section\s*A,\s*B/);
});

test('the REST filters list the values in use', async ({ request }) => {
  const r = await request.get('/api/v1/catalog/filters');
  expect(r.ok()).toBe(true);
  const { facets } = (await r.json()) as {
    facets: { kind: string; terms: { slug: string; count: number }[] }[];
  };
  expect(facets.map((f) => f.kind)).toEqual(
    expect.arrayContaining(['board', 'stream', 'subject', 'publisher']),
  );
  // Lists without products (ICSE, Kannada) are left out.
  expect(facets.find((f) => f.kind === 'board')!.terms.map((x) => x.slug)).not.toContain('icse');
  const list = await request.get('/api/v1/products?stream=commerce');
  const body = (await list.json()) as { items: { slug: string }[] };
  expect(body.items.map((i) => i.slug)).toEqual(['book-accountancy-11']);
});

test.describe('admin', () => {
  // Adds and removes a shop-wide list entry: desktop only.
  test.skip(({ isMobile }) => isMobile, 'shared catalogue lists: desktop only');
  const name = `Section Z${Date.now().toString(36)}`;
  const kitSlug = `packed-${Date.now().toString(36)}`;

  test.afterAll(async () => {
    const h = createDb(process.env.DATABASE_URL!, { max: 1 });
    await h.db.execute(sql`delete from catalog_terms where name = ${name}`);
    await h.db.execute(sql`update products set status = 'archived' where slug = ${kitSlug}`);
    await h.close();
  });

  test('admins add a section, tag a kit with it, and remove it', async ({ page }) => {
    await staffLogin(page, 'catalog@penpencil.test', '/admin/lists');
    await page.goto('/admin/lists?kind=section');
    await page.getByLabel('Name', { exact: true }).fill(name);
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByTestId('list-section')).toContainText(name);

    // The kit form offers it as a tag; packed kits show the packed stock option.
    await page.goto('/admin/kits/new');
    await expect(page.getByTestId('term-picker').getByRole('checkbox', { name })).toBeVisible();
    await expect(page.locator('#f-stockMode')).toContainText('Packed kit');
    await page.locator('#f-name').fill(`Packed art kit ${kitSlug}`);
    await page.locator('#f-slug').fill(kitSlug);
    await page.locator('#f-status').selectOption('active');
    await page.locator('#f-hsnCode').fill('9609');
    await page.locator('#f-skuCode').fill(kitSlug.toUpperCase());
    await page.locator('#f-stockMode').selectOption('packed');
    await page.locator('#f-fixedPrice').fill('450');
    await page.locator('#f-mrp').fill('500');
    await page.locator('#f-contents').fill('12 sketch pens\nA4 drawing book');
    await page.getByTestId('term-picker').getByRole('checkbox', { name }).check();
    await page.getByRole('button', { name: 'Create' }).click();
    await expect(page).toHaveURL(/\/admin\/kits\/[0-9a-f-]{36}$/);
    await expect(page.locator('#f-contents')).toHaveValue('12 sketch pens\nA4 drawing book');
    await expect(page.locator('#f-mrp')).toHaveValue('500');
    // Kits take photos like products do.
    const images = page.getByTestId('image-manager');
    await expect(images).toContainText('No images yet');
    await images.locator('#f-file').setInputFiles({
      name: 'kit.png',
      mimeType: 'image/png',
      buffer: PNG,
    });
    await images.getByLabel('Alt text').fill('Packed art kit');
    await images.getByRole('button', { name: 'Upload' }).click();
    await expect(images.getByTestId('admin-image')).toHaveCount(1);
    await page.goto(`/kits/${kitSlug}`);
    await expect(page.getByTestId('kit-packed')).toContainText('A4 drawing book');
    await expect(
      page.getByTestId('product-gallery').getByRole('img', { name: 'Packed art kit' }).first(),
    ).toBeVisible();
    await expect(page.getByTestId('product-facts')).toContainText(name);

    await page.goto('/admin/lists');
    await page.getByRole('link', { name: `Edit ${name}` }).click();
    await page.getByRole('button', { name: 'Remove' }).click();
    await expect(page.getByTestId('list-section')).not.toContainText(name);
  });
});
