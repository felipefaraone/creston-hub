import { expect, test } from '@playwright/test';
import { SUPABASE, simulateSupabase } from './support/supabase.ts';
import { openedFromHomeScreen } from './support/device.ts';

// Sign in with a 6 digit code (decision L1). Supabase is simulated (support/supabase.ts).

// On the iPhone project the install steps come before sign in in Safari (decision I1). These
// tests are about signing in, so the app is treated as opened from the home screen.
test.beforeEach(async ({ page }) => {
  await openedFromHomeScreen(page);
});

test('an invited resident signs in with the code from her email', async ({ page }) => {
  await simulateSupabase(page, {});
  await page.goto('/');
  await page.getByLabel('Your email').fill('  Ana@Example.TEST ');
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  await expect(page.getByText('ana@example.test')).toBeVisible();
  await page.getByLabel('Code').fill('123 456');
  await page.getByRole('button', { name: 'Sign in' }).click();
  // A resident lands on Today, greeted by her first name.
  await expect(page.getByText(/, Ana$/)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'No meals marked today.' })).toBeVisible();
});

// H18: the screen must not tell an outsider which emails belong to the college.
test('someone not invited sees exactly what an invited resident sees', async ({ page }) => {
  await simulateSupabase(page, { invited: false });
  await page.goto('/');
  await page.getByLabel('Your email').fill('stranger@example.test');
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  await expect(page.getByText('is invited to Creston Hub, a 6 digit code is on its way')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByText(/not been invited/)).toHaveCount(0);
});

test('a wrong or expired code is explained in plain words', async ({ page }) => {
  await simulateSupabase(page, { codeOk: false });
  await page.goto('/');
  await page.getByLabel('Your email').fill('ana@example.test');
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await page.getByLabel('Code').fill('000000');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toContainText('wrong or has expired');
});

test('a mistyped email is caught before anything is sent', async ({ page }) => {
  let sent = false;
  await page.route(`${SUPABASE}/auth/v1/otp**`, (route) => {
    sent = true;
    return route.fulfill({ status: 200, json: {} });
  });
  await page.goto('/');
  await page.getByLabel('Your email').fill('ana@example');
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await expect(page.getByRole('alert')).toContainText('full email address');
  expect(sent).toBe(false);
});

test('the sign in button waits for all 6 digits', async ({ page }) => {
  await simulateSupabase(page, {});
  await page.goto('/');
  await page.getByLabel('Your email').fill('ana@example.test');
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await page.getByLabel('Code').fill('12345');
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeDisabled();
  await expect(page.getByRole('button', { name: /New code in/ })).toBeDisabled();
});

test('someone whose access has ended sees that, and can sign out', async ({ page }) => {
  await simulateSupabase(page, { account: null });
  await page.goto('/');
  await page.getByLabel('Your email').fill('left@example.test');
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await page.getByLabel('Code').fill('123456');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'No access' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});

test('the committee login is greeted as the House Committee', async ({ page }) => {
  await simulateSupabase(page, { account: { kind: 'committee', person: null } });
  await page.goto('/');
  await page.getByLabel('Your email').fill('committee@example.test');
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await page.getByLabel('Code').fill('123456');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'What the committee puts on.' })).toBeVisible();
  await page.getByRole('button', { name: 'Account' }).locator('visible=true').click();
  await expect(page.getByRole('menu', { name: 'Account' }).getByText('House Committee')).toBeVisible();
});

test('a connection problem after sign in offers to try again, never "no access"', async ({ page }) => {
  test.setTimeout(60_000);
  await simulateSupabase(page, { account: 'offline' });
  await page.goto('/');
  await page.getByLabel('Your email').fill('ana@example.test');
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await page.getByLabel('Code').fill('123456');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Cannot connect' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('heading', { name: 'No access' })).toHaveCount(0);
  await page.unroute(`${SUPABASE}/rest/v1/accounts**`);
  await page.route(`${SUPABASE}/rest/v1/accounts**`, (route) =>
    route.fulfill({
      status: 200,
      json: [{ kind: 'resident', person: { full_name: 'Ana Test', nickname: null } }],
    }),
  );
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText(/, Ana$/)).toBeVisible();
});
