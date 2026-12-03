import { expect, test } from '@playwright/test';
import { ME, freshDb, openAt } from './support/meals.ts';

// Resident Today, the spine (M2 item 4). Same fixed clock as the meals tests: 8:30am on
// Wednesday 3 March 2027, her usual week has every meal with late dinner on Wednesdays.

test('Today greets her and lists the meals she is down for', async ({ page }) => {
  await openAt(page, freshDb(), '/today');
  await expect(page.getByText('Wednesday 3 March · Good morning, Ana')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Breakfast, lunch, late dinner.' })).toBeVisible();
  const day = page.getByRole('region', { name: 'Your day' });
  await expect(day.locator('[data-row-title]')).toHaveText(['Breakfast', 'Lunch', 'Dinner']);
  await expect(day.getByText('Late dinner')).toBeVisible();
  await expect(day.getByText('Lunch and dinner can change until 9am.')).toBeVisible();
});

test('a meal still open that she is not down for is named, with when it closes', async ({ page }) => {
  await openAt(
    page,
    freshDb({
      meal_overrides: [{ person_id: ME, on_date: '2027-03-03', meal: 'lunch', eating: false, variant: null }],
    }),
    '/today',
  );
  await expect(page.getByRole('heading', { name: 'Breakfast, late dinner.' })).toBeVisible();
  await expect(page.getByText('You are not down for lunch today. Closes 9am.')).toBeVisible();
});

test("tapping a meal opens today's window, and a change shows on Today at once", async ({ page }) => {
  const db = freshDb();
  await openAt(page, db, '/today');
  await page.getByRole('region', { name: 'Your day' }).getByRole('button', { name: 'Lunch' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'No lunch' }).click();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'No lunch' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { name: 'Breakfast, late dinner.' })).toBeVisible();
});

test('when she is away today, Today says so', async ({ page }) => {
  await openAt(
    page,
    freshDb({ absences: [{ id: 'a', person_id: ME, starts_on: '2027-03-02', ends_on: '2027-03-04' }] }),
    '/today',
  );
  await expect(page.getByText('You are marked away today')).toBeVisible();
});

test('with nothing marked and today closed, Today says so plainly', async ({ page }) => {
  // 12pm: lunch and dinner closed at 9am.
  await openAt(page, freshDb({ meal_patterns: [] }), '/today', new Date('2027-03-03T01:00:00Z'));
  await expect(page.getByRole('heading', { name: 'No meals marked today.' })).toBeVisible();
  await expect(page.getByText('Nothing on, and you are not down for any meals.')).toBeVisible();
  await expect(page.getByText("Today's meals are closed.")).toBeVisible();
});

test('Change meals opens the Meals tab', async ({ page }) => {
  await openAt(page, freshDb(), '/today');
  await page.getByRole('button', { name: 'Change meals' }).click();
  await expect(page).toHaveURL(/\/meals$/);
  await expect(page.getByRole('heading', { name: 'Two meals still open today.' })).toBeVisible();
});
