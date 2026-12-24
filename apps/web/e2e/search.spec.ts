import { expect, test } from '@playwright/test';
import { staffLogin } from './helpers';

/** Smart search (D-176): class words, short words, typos, the admin's search words. */
test('search finds what parents type', async ({ page }) => {
  await page.goto('/search?q=class+5+maths&mode=any');
  await expect(page.getByTestId('search-note')).toContainText('In Class 5');
  await expect(
    page.getByRole('link', { name: /Mathematics Textbook – Class 5/ }).first(),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: /Mathematics Textbook – Class 1 / })).toHaveCount(0);

  await page.goto('/search?q=mathmatics&mode=any');
  await expect(page.getByTestId('search-note')).toContainText('Showing results for “mathematics”');

  await page.goto('/search?q=rubber&mode=any');
  await expect(page.getByRole('link', { name: /Eraser/ }).first()).toBeVisible();
});

test('admins see searches that found nothing and add a search word', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'changes shop-wide search');
  const word = `zq${Date.now().toString(36)}`;
  await page.goto(`/search?q=${word}&mode=any`);
  await expect(page.getByTestId('search-note')).toContainText('Try fewer words');
  await page.reload(); // searched twice: the dashboard notice counts it

  await staffLogin(page, 'admin@gurukulam.test', '/admin');
  await expect(page.getByTestId('search-gaps-alert')).toContainText('found nothing');
  await page.getByTestId('search-gaps-alert').click();
  await expect(page).toHaveURL(/\/admin\/search/);
  const row = page
    .getByTestId('search-nothing')
    .getByTestId('search-query-row')
    .filter({ hasText: word });
  await expect(row).toBeVisible();
  await row.getByRole('link', { name: 'Add a search word' }).click();
  await expect(page.getByLabel('When someone types')).toHaveValue(word);
  await page.getByLabel('Also look for').fill('geometry box');
  await page.getByRole('button', { name: 'Save search word' }).click();
  await expect(page.getByRole('status').first()).toContainText('Search word saved');

  await page.goto(`/search?q=${word}&mode=any`);
  await expect(page.getByRole('link', { name: /Geometry Box/ }).first()).toBeVisible();

  await page.goto('/admin/search');
  const item = page.getByTestId('search-words').getByRole('listitem').filter({ hasText: word });
  await item.getByRole('button', { name: 'Remove' }).click();
  await expect(item).toHaveCount(0);
});
