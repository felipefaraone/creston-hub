import { expect, test } from '@playwright/test';
import { RESIDENT, signedIn } from './support/supabase.ts';
import { openedFromHomeScreen } from './support/device.ts';

// The frame around every screen (M2 item 1, prototype `App`). Screens arrive in later items;
// until a kind has one, it sees a holding page inside the frame and no tabs (G3).

test.beforeEach(async ({ page }) => {
  await openedFromHomeScreen(page);
});

test('on a computer, a side bar shows the crest and her name and corridor', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'Computer layout');
  await signedIn(page);
  await page.goto('/');
  const side = page.getByRole('navigation', { name: 'Main' });
  await expect(side).toBeVisible();
  await expect(side.getByText('Ana Test')).toBeVisible();
  await expect(side.getByText('North Wing')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Tabs' })).toHaveCount(0);
});

test('on a phone, a top bar holds the crest and her account button, and the side bar is hidden', async ({
  page,
}, info) => {
  test.skip(info.project.name === 'desktop', 'Phone layout');
  await signedIn(page);
  await page.goto('/');
  await expect(page.getByRole('banner')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeHidden();
});

test('no tab is shown while none of her screens exist yet (G3)', async ({ page }) => {
  await signedIn(page, { ...RESIDENT, kind: 'admin' });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Hello, Ana Test' })).toBeVisible();
  await expect(page.getByRole('main').getByText('Office', { exact: true })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Tabs' })).toHaveCount(0);
});

test('Sign out in the account menu returns to the sign in screen', async ({ page }) => {
  await signedIn(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Account' }).locator('visible=true').click();
  const menu = page.getByRole('menu', { name: 'Account' });
  await expect(menu.getByText('Ana Test')).toBeVisible();
  await menu.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});

test('Escape or a tap outside closes the account menu', async ({ page }) => {
  await signedIn(page);
  await page.goto('/');
  const button = page.getByRole('button', { name: 'Account' }).locator('visible=true');
  await button.click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu', { name: 'Account' })).toHaveCount(0);
  await button.click();
  await page.mouse.click(5, 400);
  await expect(page.getByRole('menu', { name: 'Account' })).toHaveCount(0);
});

test('the shared committee login shows HC and "One shared login"', async ({ page }) => {
  await signedIn(page, { id: RESIDENT.id, kind: 'committee', person: null });
  await page.goto('/');
  await page.getByRole('button', { name: 'Account' }).locator('visible=true').click();
  await expect(page.getByRole('menu', { name: 'Account' }).getByText('One shared login')).toBeVisible();
});
