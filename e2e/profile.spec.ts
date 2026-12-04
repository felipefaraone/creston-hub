import { expect, test } from '@playwright/test';
import { openAt, ME, NOW } from './support/meals.ts';
import { servePostgrest } from './support/postgrest.ts';
import { houseDb } from './support/house.ts';
import { RESIDENT, signedIn } from './support/supabase.ts';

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

// Push on this phone (M5). The real subscription needs a push service, so these check what she is
// told in each state; the delivery path is covered by the database tests and the setup run.
test('before push is set up she is told everything waits under the bell', async ({ page }, info) => {
  test.skip(info.project.name === 'phone-webkit', 'iPhone in a browser tab sees the install step instead');
  await openAt(page, profileDb(), '/profile');
  await expect(page.getByRole('region', { name: 'This phone' })).toContainText(
    'Notifications to phones are not switched on yet.',
  );
  await expect(page.getByRole('button', { name: 'Turn on' })).toHaveCount(0);
});

test('once push is set up she can turn it on for this phone', async ({ page }, info) => {
  test.skip(info.project.name === 'phone-webkit', 'iPhone in a browser tab sees the install step instead');
  const db = profileDb();
  db.tables.settings = [...db.tables.settings!, { key: 'push.vapid_public_key', value: 'B'.padEnd(87, 'A') }];
  // Headless browsers report notifications as denied whatever is granted; a phone has not asked her yet.
  await page.addInitScript(() => Object.defineProperty(Notification, 'permission', { get: () => 'default' }));
  await openAt(page, db, '/profile');
  await expect(page.getByRole('region', { name: 'This phone' })).toContainText(
    'This phone does not get your notifications yet.',
  );
  await expect(page.getByRole('button', { name: 'Turn on' })).toBeVisible();
});

test('on iPhone in a browser tab she is sent to add the app first', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone-webkit', 'iPhone only');
  // Opened in Safari, not from the home screen.
  await page.clock.setFixedTime(NOW);
  await signedIn(page);
  await servePostgrest(page, profileDb());
  await page.goto('/profile');
  await expect(page.getByRole('region', { name: 'This phone' })).toContainText(
    'add Creston Hub to your home screen',
  );
});
