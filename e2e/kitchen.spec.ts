import { expect, test, type Page } from '@playwright/test';
import { COOK, HOUSEKEEPING, kitchenDb, openAs } from './support/kitchen.ts';

// Housekeeping names table with override (M2 item 5) and the cook's screens (item 6).

const count = (page: Page, meal: string) =>
  page.getByRole('region', { name: `${meal} count` }).locator('[data-count]');
const names = (page: Page) => page.getByRole('table', { name: /^Names for/ });

test('housekeeping sees who is eating today: counts, names, dietary labels and guests', async ({ page }) => {
  await openAs(page, HOUSEKEEPING, kitchenDb(), '/meals');
  await expect(page.getByRole('heading', { name: 'Who is eating today.' })).toBeVisible();
  await expect(page.getByText('Lunch and dinner close in 30 minutes.')).toBeVisible();
  await expect(count(page, 'Breakfast')).toHaveText('2');
  await expect(count(page, 'Lunch')).toHaveText('1');
  // Bea in the dining room, Ana's guest; Ana is on late dinner.
  await expect(count(page, 'Dinner')).toHaveText('2');
  await expect(page.getByRole('region', { name: 'Dinner count' })).toContainText('1 late dinner');
  await expect(names(page).getByText('Halal')).toBeVisible();
  await expect(names(page).getByText("Ana's guest")).toBeVisible();
  await expect(names(page).getByText('Dee Left')).toHaveCount(0);
});

test('housekeeping changes a resident meal, whatever the time, and is told she has been told', async ({
  page,
}) => {
  const db = kitchenDb();
  await openAs(page, HOUSEKEEPING, db, '/meals');
  await names(page).getByRole('button', { name: 'Dinner for Bea Test' }).click();
  const w = page.getByRole('dialog', { name: 'Bea Test' });
  await w.getByRole('region', { name: 'Dinner' }).getByRole('button', { name: 'No dinner' }).click();
  await expect(page.getByRole('status')).toHaveText('Changed, and Bea has been told.');
  await expect(
    w.getByRole('region', { name: 'Dinner' }).getByRole('button', { name: 'No dinner' }),
  ).toHaveAttribute('aria-pressed', 'true');
  expect(db.tables.meal_overrides).toContainEqual(
    expect.objectContaining({
      person_id: 'p-bea',
      on_date: '2027-03-03',
      meal: 'dinner',
      eating: false,
      variant: null,
    }),
  );
  // Breakfast today closed last night for residents; housekeeping can still change it.
  await w.getByRole('region', { name: 'Breakfast' }).getByRole('button', { name: 'No breakfast' }).click();
  await expect(
    w.getByRole('region', { name: 'Breakfast' }).getByRole('button', { name: 'No breakfast' }),
  ).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(names(page).getByRole('button', { name: 'Dinner for Bea Test' })).toHaveText('No');
  await expect(count(page, 'Dinner')).toHaveText('1');
});

test('housekeeping looks at tomorrow and the week ahead, and opens any day for names', async ({ page }) => {
  await openAs(page, HOUSEKEEPING, kitchenDb(), '/meals');
  await page.getByRole('button', { name: 'Tomorrow' }).click();
  await expect(page.getByRole('heading', { name: 'Who is eating on Thu.' })).toBeVisible();
  await expect(count(page, 'Lunch')).toHaveText('2');
  await page.getByRole('button', { name: 'This week' }).click();
  await expect(page.getByRole('heading', { name: 'The week ahead.' })).toBeVisible();
  await expect(page.locator('tr[data-day]')).toHaveCount(7);
  // Saturday 6 March: Bea is away, but the away dates are hers to clear; her marks decide the count.
  await page.getByRole('button', { name: 'Sat names' }).click();
  await expect(page.getByRole('heading', { name: 'Who is eating on Sat.' })).toBeVisible();
});

test('housekeeping sees who never set up meals, and who is away', async ({ page }) => {
  await openAs(page, HOUSEKEEPING, kitchenDb(), '/meals');
  await expect(page.getByRole('region', { name: 'Never set up their meals' })).toContainText(
    'Cleo TestNo usual week, so not counted',
  );
  await expect(page.getByRole('region', { name: 'Away this week' })).toContainText('Bea Test');
  await expect(page.getByRole('region', { name: 'Away this week' })).toContainText('Sat 6 Mar to Sun 7 Mar');
  // Dee has left: her away period is not listed (fresh review L3).
  await expect(page.getByRole('region', { name: 'Away this week' }).locator('[data-row]')).toHaveCount(1);
});

test('housekeeping finds a resident by name and can show only gaps', async ({ page }) => {
  await openAs(page, HOUSEKEEPING, kitchenDb(), '/meals');
  await page.getByLabel('Find a resident').fill('cle');
  await expect(names(page).locator('tbody tr')).toHaveCount(1);
  await page.getByLabel('Find a resident').fill('');
  await page.getByRole('button', { name: 'Only gaps' }).click();
  await expect(names(page).getByText('Ana Test')).toHaveCount(0);
  await expect(names(page).getByText('Bea Test')).toBeVisible();
});

test('the cook sees today and tomorrow, with names and labels, and cannot change anything', async ({
  page,
}) => {
  const db = kitchenDb();
  await openAs(page, COOK, db, '/today');
  await expect(page.getByRole('heading', { name: "Today's names." })).toBeVisible();
  await expect(page.getByText('Lunch and dinner close in 30 minutes.')).toBeVisible();
  await expect(count(page, 'Breakfast')).toHaveText('2');
  await expect(names(page).getByText('Halal')).toBeVisible();
  await expect(names(page).getByRole('button')).toHaveCount(0);
  await expect(page.getByLabel('Find a resident')).toHaveCount(0);
  await page.getByRole('button', { name: 'Tomorrow' }).click();
  await expect(page.getByRole('heading', { name: "Tomorrow's names." })).toBeVisible();
  // The cook has no access to away dates (doc 05 §3): she never reads them, nor the marks table
  // whose rows carry them; her marks come through kitchen_marks (fresh review H1).
  expect(db.calls.filter((c) => c.path === 'absences' || c.path === 'meal_overrides')).toEqual([]);
  expect(db.calls.some((c) => c.path === 'rpc/kitchen_marks')).toBe(true);
  expect(db.calls.filter((c) => c.method !== 'GET' && !c.path.startsWith('rpc/kitchen_'))).toEqual([]);
});

test('the cook sees the week ahead and the guests, counted', async ({ page }) => {
  await openAs(page, COOK, kitchenDb(), '/week');
  await expect(page.getByRole('heading', { name: 'What is coming.' })).toBeVisible();
  await expect(page.locator('tr[data-day]')).toHaveCount(7);
  const guests = page.getByRole('region', { name: 'Guests this week' });
  await expect(guests).toContainText('Maria Test');
  await expect(guests).toContainText('Maria Test, with Ana');
  await expect(guests).toContainText('Wed 3 Mar, dinner');
  await expect(guests.getByText('Counted')).toBeVisible();
});

test('the cook has Today, This week and the Calendar, and nothing to add there', async ({ page }) => {
  const db = kitchenDb();
  db.tables.feasts = [];
  db.tables.duty_types = [];
  db.tables.assignments = [];
  await openAs(page, COOK, db, '/calendar');
  const nav = page.getByRole('navigation', { name: /Main|Tabs/ }).locator('visible=true');
  await expect(nav.getByRole('button')).toHaveText([/Today/, /This week/, /Calendar/]);
  await expect(page.getByRole('heading', { name: "The kitchen's month." })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add a feast day' })).toHaveCount(0);
});

test('the kitchen can print the day: counts and names on paper, no menus or search', async ({ page }) => {
  await openAs(page, COOK, kitchenDb(), '/today');
  await page.evaluate(() => {
    (window as unknown as { printed: number }).printed = 0;
    window.print = () => {
      (window as unknown as { printed: number }).printed++;
    };
  });
  // Print sits with the names it prints (12 Dec).
  await page.getByRole('region', { name: 'Names' }).getByRole('button', { name: 'Print' }).click();
  expect(await page.evaluate(() => (window as unknown as { printed: number }).printed)).toBe(1);
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByRole('table', { name: /Names for/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Print' })).toBeHidden();
  await expect(page.getByRole('group', { name: 'Which day' })).toBeHidden();
});
