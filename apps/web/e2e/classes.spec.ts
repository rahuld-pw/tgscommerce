import { expect, test } from '@playwright/test';
import { createDb, sql } from '@gk/db';
import { staffLogin } from './helpers';

// Class names show shop-wide: desktop only, and put back afterwards (D-186).
test.skip(({ isMobile }) => isMobile, 'shared shop content: desktop only');

test.afterAll(async () => {
  const h = createDb(process.env.DATABASE_URL!, { max: 1 });
  await h.db.execute(sql`delete from settings where key = 'class_levels'`);
  await h.close();
});

test('admins rename a class, add one and the shop and app use the names', async ({
  page,
  browser,
  request,
}) => {
  await staffLogin(page, 'catalog@gurukulam.test', '/admin/classes');
  await expect(page.getByRole('heading', { name: 'Classes', level: 1 })).toBeVisible();
  const first = page.getByTestId('class-level').first();
  await first.getByRole('textbox').fill('Pre-KG');
  await page.getByRole('button', { name: 'Save classes' }).click();
  await expect(page.getByText('Classes saved.')).toBeVisible();

  await page.getByLabel('Name', { exact: true }).fill('Playgroup');
  // One choice per gap: before the first class and after the last.
  await expect(page.getByLabel('Position').locator('option')).toHaveText([
    'Before Pre-KG',
    'After Class 12',
  ]);
  await page.getByLabel('Position').selectOption({ label: 'Before Pre-KG' });
  await page.getByRole('button', { name: 'Add class' }).click();
  await expect(page.getByText('Class added.')).toBeVisible();
  await expect(page.getByTestId('class-level').first().getByRole('textbox')).toHaveValue(
    'Playgroup',
  );

  // Removing a class that products use is refused.
  const used = page.getByTestId('class-level').filter({ hasText: 'In use' }).first();
  await expect(used).toBeVisible();

  // Signup is for signed-out visitors.
  const anon = await browser.newPage();
  await anon.goto('/signup');
  const grade = anon.getByLabel('Class');
  await expect(grade.locator('option', { hasText: 'Playgroup' })).toHaveCount(1);
  await expect(grade.locator('option', { hasText: 'Pre-KG' })).toHaveCount(1);

  await anon.close();

  const r = await request.get('/api/v1/catalog/classes');
  expect(r.status()).toBe(200);
  const body = (await r.json()) as { levels: { label: string }[] };
  expect(body.levels.slice(0, 2).map((l) => l.label)).toEqual(['Playgroup', 'Pre-KG']);
});
