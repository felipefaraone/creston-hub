import { expect, test, type Page } from '@playwright/test';
import { RESIDENT } from './support/supabase.ts';
import { ME, freshDb, openMeals as open } from './support/meals.ts';

// Resident Meals (M2 item 3): one flow per daily action against simulated Supabase (G5).
// The clock is fixed at 8:30am on Wednesday 3 March 2027, Sydney summer time: lunch and dinner
// are open until 9am, breakfast and packed lunch for today closed last night. Invented data only.

const dayRows = (page: Page) => page.locator('[data-dayrow]');
const window = (page: Page) => page.getByRole('dialog');

test('the week shows today and the next six days, with her usual meals', async ({ page }) => {
  await open(page, freshDb());
  await expect(page.getByRole('heading', { name: 'Two meals still open today.' })).toBeVisible();
  await expect(page.getByText('Not marked means not eating.')).toBeVisible();
  await expect(dayRows(page)).toHaveCount(7);
  await expect(dayRows(page).first()).toHaveAttribute('aria-current', 'date');
  await expect(dayRows(page).first()).toContainText('Wed');
  await expect(dayRows(page).first().getByRole('img', { name: 'Late dinner' })).toBeVisible();
  await expect(dayRows(page).nth(1).getByRole('img', { name: 'Dinner' })).toBeVisible();
});

test('marking a meal: she says no dinner today and the week shows it at once', async ({ page }) => {
  const db = freshDb();
  await open(page, db);
  await dayRows(page).first().click();
  await expect(window(page).getByRole('heading', { name: 'Wednesday 3 March' })).toBeVisible();
  const noDinner = window(page).getByRole('button', { name: 'No dinner' });
  await noDinner.click();
  // The window shows live data: the option is highlighted from what the database now holds.
  await expect(noDinner).toHaveAttribute('aria-pressed', 'true');
  expect(db.tables.meal_overrides).toEqual([
    expect.objectContaining({
      person_id: ME,
      on_date: '2027-03-03',
      meal: 'dinner',
      eating: false,
      variant: null,
    }),
  ]);
  await page.keyboard.press('Escape');
  await expect(dayRows(page).first().getByRole('img', { name: 'No dinner' })).toBeVisible();
  await expect(dayRows(page).first()).toContainText('changed');
});

test('a choice that has closed is locked and says closed; marking never asks to confirm', async ({
  page,
}) => {
  await open(page, freshDb());
  await dayRows(page).first().click();
  const breakfast = window(page).getByRole('region', { name: 'Breakfast' });
  await expect(breakfast.getByRole('button', { name: /Yes, breakfast/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(breakfast.getByRole('button', { name: /No breakfast/ })).toBeDisabled();
  await expect(breakfast.getByRole('button', { name: /No breakfast/ })).toContainText('closed');
  const lunch = window(page).getByRole('region', { name: 'Lunch' });
  await expect(lunch.getByRole('button', { name: /Packed/ })).toBeDisabled();
  await expect(lunch.getByRole('button', { name: /In the dining room/ })).toContainText('until 9am today');
});

test('when the database refuses a late mark, the screen says it has closed (G4)', async ({ page }) => {
  const db = freshDb();
  db.refuse = (table) => (table === 'meal_overrides' ? 'This meal has closed' : null);
  await open(page, db);
  await dayRows(page).first().click();
  await window(page)
    .getByRole('button', { name: /No lunch/ })
    .click();
  await expect(page.getByRole('status')).toHaveText('That has just closed.');
  await expect(window(page).getByRole('button', { name: /In the dining room/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('changing one day, then going back to her usual week for it', async ({ page }) => {
  const db = freshDb({
    meal_overrides: [
      {
        person_id: ME,
        on_date: '2027-03-04',
        meal: 'lunch',
        eating: true,
        variant: 'packed',
        changed_by: RESIDENT.id,
      },
    ],
  });
  await open(page, db);
  await expect(dayRows(page).nth(1)).toContainText('changed');
  await dayRows(page).nth(1).click();
  await window(page).getByRole('button', { name: 'Changed for this day. Go back to my usual week' }).click();
  await expect(window(page).getByRole('button', { name: /In the dining room/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(db.tables.meal_overrides).toEqual([]);
});

test('a change housekeeping made is shown as theirs', async ({ page }) => {
  await open(
    page,
    freshDb({
      meal_overrides: [
        {
          person_id: ME,
          on_date: '2027-03-05',
          meal: 'dinner',
          eating: false,
          variant: null,
          changed_by: 'someone-else',
        },
      ],
    }),
  );
  await dayRows(page).nth(2).click();
  await expect(window(page).getByText('Housekeeping changed this.')).toBeVisible();
});

test('her usual week: setting every Friday to late dinner saves the whole week', async ({ page }) => {
  const db = freshDb();
  await open(page, db);
  await page.getByRole('button', { name: 'My usual week' }).click();
  await expect(page.getByRole('heading', { name: 'Your usual week.' })).toBeVisible();
  await dayRows(page).nth(4).click();
  await expect(window(page).getByRole('heading', { name: 'Every Friday' })).toBeVisible();
  await window(page)
    .getByRole('region', { name: 'Dinner' })
    .getByRole('button', { name: 'Late dinner' })
    .click();
  await expect(
    window(page).getByRole('region', { name: 'Dinner' }).getByRole('button', { name: 'Late dinner' }),
  ).toHaveAttribute('aria-pressed', 'true');
  const call = db.calls.find((c) => c.path === 'rpc/set_my_usual_week');
  const slots = (call?.body as { slots: { weekday: number; meal: string; variant: string }[] }).slots;
  expect(slots).toHaveLength(21);
  expect(slots).toContainEqual({ weekday: 5, meal: 'dinner', variant: 'late' });
});

test('away: she picks the first and last day, then says she is back', async ({ page }) => {
  const db = freshDb();
  db.rpc.set_away = ({ starts_on, ends_on }) => {
    db.tables.absences!.push({ id: 'away-1', person_id: ME, starts_on, ends_on });
    return 'away-1';
  };
  db.rpc.cancel_away = () => {
    db.tables.absences = [];
    return null;
  };
  await open(page, db);
  await page.getByRole('button', { name: /I will be away/ }).click();
  await expect(window(page).getByText('Tap the first day, then the last.')).toBeVisible();
  await expect(window(page).locator('[data-day="2027-03-02"]')).toBeDisabled();
  await window(page).locator('[data-day="2027-03-10"]').click();
  await window(page).locator('[data-day="2027-03-12"]').click();
  await expect(window(page).getByText('Wed 10 Mar to Fri 12 Mar. Meals cleared.')).toBeVisible();
  await window(page).getByRole('button', { name: 'I will be away' }).click();
  expect(db.calls.find((c) => c.path === 'rpc/set_away')?.body).toEqual({
    starts_on: '2027-03-10',
    ends_on: '2027-03-12',
  });
  const away = page.getByRole('region', { name: 'You are away' });
  await expect(away.getByText('Wed 10 Mar to Fri 12 Mar')).toBeVisible();
  await away.getByRole('button', { name: 'I am not away' }).click();
  await window(page).getByRole('button', { name: 'Yes, I am back' }).click();
  await expect(page.getByText('You are away')).toHaveCount(0);
  expect(db.calls.find((c) => c.path === 'rpc/cancel_away')?.body).toEqual({ away: 'away-1' });
});

test('bring a friend: today is too late, tomorrow works, and a waiting guest can be withdrawn', async ({
  page,
}) => {
  const db = freshDb();
  await open(page, db);
  await page.getByRole('button', { name: /Bring a friend to a meal/ }).click();
  await expect(window(page).getByText('Counted once you send. Housekeeping confirms.')).toBeVisible();
  await expect(window(page).getByText(/\$/)).toHaveCount(0);
  // The first day she can pick is the first one with enough notice: today is not offered.
  await expect(window(page).getByText("A day's notice, so from Thu 4 Mar.")).toBeVisible();
  await window(page).getByRole('button', { name: 'Which day' }).click();
  await expect(page.getByRole('option', { name: 'Today' })).toHaveCount(0);
  await page.getByRole('option', { name: 'Tomorrow' }).click();
  await window(page).getByLabel("Your friend's name").fill('Maria Test');
  await window(page)
    .getByRole('group', { name: 'Which meal' })
    .getByRole('button', { name: 'Lunch' })
    .click();
  // A guest can have a dietary code too, and a note for housekeeping (change record 007).
  await window(page).getByRole('button', { name: 'Dietary need' }).click();
  await page.getByRole('option', { name: 'Gluten free' }).click();
  await window(page).getByLabel('For housekeeping (optional)').fill('Coming from the library');
  await window(page).getByRole('button', { name: 'Add her to the count' }).click();
  await expect(page.getByRole('status')).toHaveText('Maria Test is on the count.');
  expect(db.calls.find((c) => c.path === 'rpc/ask_for_guest')?.body).toEqual({
    on_date: '2027-03-04',
    meal: 'lunch',
    guest_name: 'Maria Test',
    diet: 'gluten_free',
    note: 'Coming from the library',
  });
  // One call only: no separate writes to requests or guests from the screen (fresh review M1).
  expect(db.calls.filter((c) => c.method === 'POST' && !c.path.startsWith('rpc/'))).toEqual([]);
  // What she just added is marked for a moment, so she sees where it went (11 Dec).
  await expect(page.locator('[data-row].just-added')).toContainText('Maria Test at lunch');
  await expect(page.getByText('Thu 4 Mar. Waiting. Gluten free')).toBeVisible();
  db.tables.guest_meals![0]!.status = 'requested';
  await page.reload();
  await expect(page.getByText('Maria Test at lunch')).toBeVisible();
  await page.getByRole('button', { name: 'Withdraw' }).click();
  await window(page).getByRole('button', { name: 'Withdraw' }).click();
  await expect(page.getByText('Maria Test at lunch')).toHaveCount(0);
  expect(db.tables.requests![0]!.status).toBe('withdrawn');
  expect(db.calls.filter((c) => c.method === 'DELETE')).toEqual([]);
});

test('the meals screen has no runtime errors and every row button is 124px', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(
    page,
    freshDb({
      absences: [{ id: 'a', person_id: ME, starts_on: '2027-03-20', ends_on: '2027-03-22' }],
      guest_meals: [
        {
          id: 'g',
          request_id: 'r',
          host_person_id: ME,
          on_date: '2027-03-05',
          meal: 'dinner',
          guest_names: 'Bea Test',
          status: 'requested',
        },
      ],
    }),
  );
  await expect(page.getByText('Bea Test at dinner')).toBeVisible();
  const widths = await page.$$eval('[data-row-action] > *', (els) =>
    els.map((e) => Math.round(e.getBoundingClientRect().width)),
  );
  expect(widths).toEqual([124, 124]);
  const offsets = await page.$$eval('[data-dayrow], [data-row]', (rows) =>
    rows.flatMap((row) => {
      const r = row.getBoundingClientRect();
      return [...row.querySelectorAll('[data-row-trail]')].map((t) => {
        const b = t.getBoundingClientRect();
        return Math.abs(b.top + b.height / 2 - (r.top + r.height / 2));
      });
    }),
  );
  expect(offsets.filter((o) => o > 2)).toEqual([]);
  expect(errors).toEqual([]);
});

test('away over days she is already away says so in plain words, not "check your internet"', async ({
  page,
}) => {
  const db = freshDb();
  db.refuse = (name) =>
    name === 'set_away'
      ? 'conflicting key value violates exclusion constraint "absences_do_not_overlap"'
      : null;
  await open(page, db);
  await page.getByRole('button', { name: /I will be away/ }).click();
  await window(page).locator('[data-day="2027-03-10"]').click();
  await window(page).getByRole('button', { name: 'I will be away' }).click();
  await expect(page.getByRole('status')).toHaveText('You are already away on some of those days.');
});

test('before her first usual week, the window says what setting one means', async ({ page }) => {
  await open(page, freshDb({ meal_patterns: [] }));
  await page.getByRole('button', { name: 'My usual week' }).click();
  await dayRows(page).first().click();
  await expect(window(page).getByText('Once it is set, meal reminders stop.')).toBeVisible();
});

// Prototype, Meals, Shortcuts: the third row. It opens the question in Help, already on screen.
test('Say something about a meal opens that question in Help', async ({ page }) => {
  await open(page, freshDb());
  await page.getByRole('button', { name: /Say something about a meal/ }).click();
  await expect(page).toHaveURL(/\/help$/);
  await expect(page.getByRole('dialog').getByRole('group', { name: 'Meal' })).toBeVisible();
});
