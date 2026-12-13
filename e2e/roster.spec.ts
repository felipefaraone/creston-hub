import { expect, test } from '@playwright/test';
import { NOW } from './support/meals.ts';
import { signedIn } from './support/supabase.ts';
import { openedFromHomeScreen } from './support/device.ts';
import { servePostgrest } from './support/postgrest.ts';
import { dutyDb, KEEPER, OFFICE } from './support/duties.ts';

// Rosters (M3). Fixed clock: 8:30am on Wednesday 3 March 2027, so the week shown starts Monday
// 1 March. The office writes reception and the night phone; housekeeping the kitchen shifts.

async function open(
  page: import('@playwright/test').Page,
  db: ReturnType<typeof dutyDb>,
  account: object,
  path: string,
) {
  await openedFromHomeScreen(page);
  await page.clock.setFixedTime(NOW);
  await signedIn(page, account);
  await servePostgrest(page, db);
  await page.goto(path);
}

test('the office sees the week of reception and the night phone, without kitchen shifts', async ({
  page,
}) => {
  await open(page, dutyDb(), OFFICE, '/schedule');
  await expect(page.getByText('Week of 1 March')).toBeVisible();
  const roster = page.getByRole('table', { name: 'Roster' });
  await expect(roster.getByRole('row')).toHaveCount(3);
  await expect(roster.getByRole('button', { name: 'Reception, Wed 3 Mar' })).toContainText('Ana');
  await expect(roster.getByRole('button', { name: 'Night phone, Wed 3 Mar' })).toContainText('Bea');
  await expect(roster).not.toContainText('Kitchen shift');
  await expect(page.getByText('Everything this week is published.')).toBeVisible();
});

test('putting someone on makes a draft, and publishing tells everyone once', async ({ page }) => {
  const db = dutyDb();
  await open(page, db, OFFICE, '/schedule');
  await page.getByRole('button', { name: 'Reception, Fri 5 Mar' }).click();
  const sheet = page.getByRole('dialog');
  // A dropdown for who, and the start time said the Australian way (13 Dec).
  await sheet.getByRole('button', { name: 'Put someone on' }).click();
  await page.getByRole('option', { name: 'Bea Test' }).click();
  await sheet.getByRole('group', { name: 'Start time' }).getByRole('button', { name: '5pm' }).click();
  await sheet.getByRole('button', { name: 'Put her on' }).click();
  await expect(page.getByText('Bea is on. Publish to tell her.')).toBeVisible();
  const put = db.calls.find((c) => c.method === 'POST' && c.path === 'assignments')?.body;
  expect(put).toMatchObject({
    person_id: 'p-bea',
    on_date: '2027-03-05',
    starts_at: '17:00',
    ends_at: '18:00',
    published_at: null,
  });
  await page.keyboard.press('Escape');

  await expect(page.getByText('1 duty is not published yet.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Publish this week' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Publish it' }).click();
  await expect(page.getByText('Published. Everyone on it has been told.')).toBeVisible();
  const patch = db.calls.filter((c) => c.method === 'PATCH' && c.path === 'assignments');
  expect(patch).toHaveLength(1);
});

test('taking a published duty off asks first, because she is told at once', async ({ page }) => {
  const db = dutyDb();
  await open(page, db, OFFICE, '/schedule');
  await page.getByRole('button', { name: 'Reception, Wed 3 Mar' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: /^Take .* off$/ }).click();
  await expect(sheet).toContainText('Ana Test is told straight away');
  expect(db.calls.some((c) => c.method === 'DELETE')).toBe(false);
  await sheet.getByRole('button', { name: 'Take her off' }).click();
  await expect(page.getByText('Ana is off it and has been told.')).toBeVisible();
});

test('copy into next week makes drafts a week later and moves to that week', async ({ page }) => {
  const db = dutyDb();
  await open(page, db, OFFICE, '/schedule');
  await page.getByRole('button', { name: 'Copy into next week' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Copy it' }).click();
  await expect(page.getByText('Copied. Change what you need, then publish it.')).toBeVisible();
  const rows = db.calls.find((c) => c.method === 'POST' && c.path === 'assignments')?.body as Record<
    string,
    unknown
  >[];
  expect(rows.map((r) => r.on_date).sort()).toEqual(['2027-03-10', '2027-03-10', '2027-03-11']);
  expect(rows.every((r) => r.published_at === null)).toBe(true);
  await expect(page.getByText('Week of 8 March')).toBeVisible();
});

test('housekeeping writes the kitchen roster and sets chores', async ({ page }) => {
  const db = dutyDb();
  await open(page, db, KEEPER, '/house-care');
  const roster = page.getByRole('table', { name: 'Roster' });
  await expect(roster.getByRole('button', { name: 'Kitchen shift, Fri 5 Mar' })).toContainText('Ana');
  await expect(roster).not.toContainText('Reception');

  await page.getByRole('group', { name: 'House care' }).getByRole('button', { name: 'Chores' }).click();
  await page.getByRole('button', { name: /Bea Test/ }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel('Chore').fill('Sweep the stairs');
  await sheet.locator('[data-day="2027-03-26"]').click();
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Saved. She sees it on Today.')).toBeVisible();
  expect(db.calls.find((c) => c.method === 'POST' && c.path === 'chores')?.body).toMatchObject({
    person_id: 'p-bea',
    title: 'Sweep the stairs',
    starts_on: '2027-03-03',
    ends_on: '2027-03-26',
  });
});
