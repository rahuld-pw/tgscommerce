import { expect, test } from '@playwright/test';
import { createDb, sql } from '@gk/db';
import { customerLogin, freshPhone, staffLogin } from './helpers';

/** Pack ahead (D-170): the school's store packs a pre-order's bag; the parent sees it. */
test('a store packs a pre-order bag and the parent sees it is ready', async ({ page }) => {
  test.setTimeout(90_000);
  const h = createDb(process.env.DATABASE_URL!, { max: 1 });
  const [ids] = (await h.db.execute(sql`
    select (select id from locations where code = 'GK-BLR-N') as north,
           (select id from booklists where grade = 1 and status = 'published' limit 1) as list,
           array(select id::text from skus where sku_code in ('BOOK-ENGLISH-1', 'PENCILS-HB')) as skus`)) as unknown as {
    north: string;
    list: string;
    skus: string[];
  }[];
  await h.close();

  const phone = freshPhone();
  await customerLogin(page, phone, '/account');
  await expect(page).toHaveURL(/\/account$/);
  const res = await page.request.post(`/api/v1/booklists/${ids!.list}/preorder`, {
    data: { skuIds: ids!.skus },
  });
  expect(res.ok()).toBe(true);

  await page.context().clearCookies();
  await staffLogin(page, 'staff.gk-blr-n@gurukulam.test', `/store/${ids!.north}/pack-ahead`);
  await expect(page.getByTestId('pick-list').first()).toContainText('BOOK-ENGLISH-1');
  const bag = page.getByTestId('pack-bag').filter({ hasText: `••${phone.slice(-4)}` });
  await expect(bag).toContainText('Ready to pack');
  await bag.getByRole('button', { name: 'Pack bag' }).click();
  await expect(bag).toContainText('Packed');
  await expect(bag).toContainText(/PK-[A-Z2-9]{6}/);

  // The parent's pre-order says the bag is packed; cancelling puts it back on the shelf.
  await page.context().clearCookies();
  await customerLogin(page, phone, '/account/preorders');
  await expect(page).toHaveURL(/\/account\/preorders$/);
  await expect(page.getByTestId('preorder-packed').first()).toContainText(
    /Your bag PK-\w+ is packed/,
  );
  await page.getByRole('button', { name: 'Cancel pre-order' }).first().click();
  await expect(page.getByTestId('preorder-packed')).toHaveCount(0);
});
