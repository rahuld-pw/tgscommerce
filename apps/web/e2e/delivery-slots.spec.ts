import { expect, test } from '@playwright/test';
import { createDb, sql } from '@gk/db';
import { choosePincode, customerLogin, freshPhone, staffLogin } from './helpers';

/** Delivery windows (D-165): the store sets them, a parent books one, the agent sees it. */
test.describe('delivery windows', () => {
  test.skip(({ isMobile }) => isMobile, 'changes a shared store setting: desktop only');

  test.afterAll(async () => {
    const h = createDb(process.env.DATABASE_URL!, { max: 1 });
    await h.db.execute(sql`
      update locations set delivery_windows = null, delivery_window_capacity = null
       where code = 'GK-BLR-N'`);
    await h.close();
  });

  test('a manager sets windows, a parent books one and the agent sees the drop under it', async ({
    page,
    browser,
  }) => {
    test.setTimeout(90_000);
    const h = createDb(process.env.DATABASE_URL!, { max: 1 });
    const [north] = (await h.db.execute(
      sql`select id from locations where code = 'GK-BLR-N'`,
    )) as unknown as { id: string }[];
    await h.close();

    const manager = await browser.newPage();
    await staffLogin(manager, 'manager.gk-blr-n@gurukulam.test', `/store/${north!.id}/today`);
    const card = manager.getByTestId('delivery-windows');
    await card.getByLabel('Windows').fill('09:00-12:00, 16:00-19:00');
    for (const d of ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'])
      await card.getByLabel(d, { exact: true }).check();
    await card.getByLabel('Drops per window').fill('50');
    await card.getByRole('button', { name: 'Save' }).click();
    await expect(card.getByText('Delivery windows saved')).toBeVisible();
    await manager.close();

    await customerLogin(page, freshPhone(), '/account');
    await expect(page).toHaveURL(/\/account$/);
    await page.goto('/');
    await choosePincode(page, '560094');
    await page.goto('/p/uniform-shirt');
    await page
      .getByTestId('add-to-cart')
      .getByLabel(/Deliver to me/)
      .check();
    await page.getByTestId('add-to-cart').getByRole('button', { name: 'Add to cart' }).click();
    await expect(page.getByTestId('cart-status')).toContainText('Added to cart');
    await page.goto('/checkout');
    const form = page.getByTestId('address-form');
    await form.getByLabel('Full name').fill('E2E Window');
    await form.getByLabel('Mobile number').fill('9876543210');
    await form.getByLabel('House / flat, street').fill('1, Test Road');
    await form.getByLabel('City').fill('Bengaluru');
    await form.getByLabel('Pincode').fill('560094');
    await form.getByRole('button', { name: 'Save address' }).click();
    await page.getByTestId('place-order').click();
    await page.getByTestId('fake-pay').click();
    await expect(page.getByTestId('order-placed')).toBeVisible();
    const orderNo = (await page.getByTestId('order-no').innerText()).replace('Order ', '');

    const picker = page.getByTestId('delivery-slot-picker');
    await expect(picker).toContainText('Choose a delivery window');
    await picker.locator('label').filter({ hasText: '16:00–19:00' }).first().click();
    await picker.getByRole('button', { name: 'Book' }).click();
    await expect(picker).toContainText('Delivery window booked');
    await page.reload();
    await expect(page.getByTestId('delivery-slot-picker')).toContainText(
      /Delivery window: .*16:00–19:00/,
    );

    // The store assigns the agent and starts packing; the agent sees the drop under its window.
    const staff = await browser.newPage();
    await staffLogin(staff, 'staff.gk-blr-n@gurukulam.test', `/store/${north!.id}/today`);
    await staff.goto(`/store/${north!.id}/orders?status=all&q=${orderNo}`);
    await expect(staff.getByTestId('delivery-window')).toContainText('16:00–19:00');
    await staff.getByTestId('shipment-row').getByRole('link').first().click();
    await staff.getByLabel('Agent').selectOption({ index: 1 });
    await staff.getByRole('button', { name: 'Save' }).click();
    await expect(staff.getByTestId('form-status').first()).toContainText('Agent saved');
    await staff.reload();
    await staff.getByRole('button', { name: 'Start packing' }).click();
    await expect(staff.getByTestId('shipment-status')).toHaveText('Being packed');
    await staff.close();

    const agent = await browser.newPage();
    await staffLogin(agent, 'agent.gk-blr-n@gurukulam.test', '/agent');
    const group = agent
      .getByTestId('agent-window')
      .filter({ has: agent.getByRole('link', { name: `Drop ${orderNo}-1` }) });
    await expect(group.locator('h2')).toContainText('16:00–19:00');
    await agent.close();
  });
});
