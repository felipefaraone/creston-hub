import { expect, test } from '@playwright/test';
import { openAt, ME } from './support/meals.ts';
import { houseDb } from './support/house.ts';
import { RESIDENT } from './support/supabase.ts';

// Profile and notification switches (M4). Fixed clock as elsewhere.

function profileDb() {
  const db = houseDb({
    person_details: [{ person_id: ME, email: 'ana@example.test', mobile: null, room: '7' }],
    person_diets: [{ person_id: ME, diet: 'halal' }],
    notification_prefs: [{ account_id: RESIDENT.id, kind: 'notice', enabled: false }],
  });
  return db;
}

test('the account menu opens her profile; name and email are read only', async ({ page }) => {
  await openAt(page, profileDb(), '/today');
  await page.getByRole('button', { name: 'Account' }).locator('visible=true').click();
  await page.getByRole('menuitem', { name: 'Profile and notifications' }).click();
  await expect(page).toHaveURL(/\/profile$/);
  await expect(page.getByText('ana@example.test')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Dietary code' })).toContainText('Halal');
  // Her room is never shown on her profile.
  await expect(page.getByText('Room 7')).toHaveCount(0);
});

test('she saves what people call her, her mobile and her birthday', async ({ page }) => {
  const db = profileDb();
  await openAt(page, db, '/profile');
  await page.getByLabel('What people call you').fill('Annie');
  await page.getByLabel('Mobile').fill('0412 345 678');
  await page.getByLabel('Birthday day').fill('9');
  await page.getByRole('group', { name: 'Birthday month' }).getByRole('button', { name: 'Jun' }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Saved.')).toBeVisible();
  expect(db.calls.find((c) => c.method === 'PATCH' && c.path === 'people')?.body).toEqual({
    nickname: 'Annie',
    birthday_day: 9,
    birthday_month: 6,
  });
  expect(db.calls.find((c) => c.method === 'PATCH' && c.path === 'person_details')?.body).toEqual({
    mobile: '+61412345678',
  });
});

test('she switches optional notifications; the always on ones have no switch', async ({ page }) => {
  const db = profileDb();
  await openAt(page, db, '/profile');
  await expect(page.getByRole('button', { name: 'Ordinary notices: off' })).toBeVisible();
  await page.getByRole('button', { name: 'Someone needs cover: on' }).click();
  await expect(page.getByText('Switched off.')).toBeVisible();
  expect(db.calls.find((c) => c.method === 'POST' && c.path === 'notification_prefs')?.body).toEqual({
    account_id: RESIDENT.id,
    kind: 'cover_requested',
    enabled: false,
  });
  await expect(page.getByRole('region', { name: 'Always on' }).getByRole('button')).toHaveCount(0);
});
