import { expect, test } from '@playwright/test';
import { customerLogin, freshPhone, panelLink } from './helpers';

// The browser's location, for the map pin (D-203).
test.use({ geolocation: { latitude: 12.9716, longitude: 77.5946 }, permissions: ['geolocation'] });

// Customers manage their saved addresses from My account (D-201).
test('add, change, make default and remove addresses', async ({ page, isMobile }) => {
  await customerLogin(page, freshPhone(), '/account');
  if (isMobile) await page.goto('/account/addresses');
  else await panelLink(page, 'My addresses');
  await expect(page).toHaveURL(/\/account\/addresses$/);

  const add = page.getByTestId('add-address');
  const fill = async (line1: string) => {
    await add.getByLabel('Full name').fill('Asha Rao');
    await add.getByLabel('Mobile number').fill('9900011122');
    await add.getByLabel(/House|Address line 1|Flat/).fill(line1);
    await add.getByLabel('City').fill('Bengaluru');
    await add.getByLabel('Pincode').fill('560094');
    await add.getByRole('button', { name: 'Save address' }).click();
  };
  // The first one gets a map pin from the current location (D-203).
  await add.getByRole('button', { name: 'Use my current location' }).click();
  await expect(add.getByTestId('pin-saved')).toBeVisible();
  await expect(add.getByRole('link', { name: 'Check on the map' })).toHaveAttribute(
    'href',
    /query=12\.9716,77\.5946/,
  );
  await fill('12 Temple Road');
  await expect(page.getByTestId('address-card')).toHaveCount(1);
  await expect(page.getByTestId('address-pinned')).toHaveCount(1);
  // The add form starts again without a pin.
  await expect(add.getByRole('button', { name: 'Use my current location' })).toBeVisible();
  await fill('7 Lake View');
  const cards = page.getByTestId('address-card');
  await expect(cards).toHaveCount(2);
  await expect(page.getByTestId('address-pinned')).toHaveCount(1);
  await expect(cards.first()).toContainText('Default');
  await expect(cards.first()).toContainText('12 Temple Road');

  // Make the second one the default.
  const lake = cards.filter({ hasText: '7 Lake View' });
  await lake.getByRole('button', { name: 'Make default' }).click();
  await expect(cards.first()).toContainText('7 Lake View');
  await expect(cards.first()).toContainText('Default');

  // Change it.
  await cards.first().getByText('Change or remove').click();
  await cards.first().getByLabel('Label (optional)').fill('Grandparents');
  await cards.first().getByRole('button', { name: 'Save address' }).click();
  await expect(cards.first()).toContainText('Grandparents');

  // Remove it (the section is still open); the other address becomes the default.
  await cards.first().getByRole('button', { name: 'Remove this address' }).click();
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText('12 Temple Road');
  await expect(cards.first()).toContainText('Default');
});
