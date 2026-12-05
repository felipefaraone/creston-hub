import { expect, test } from '@playwright/test';
import { openAt } from './support/meals.ts';
import { houseDb } from './support/house.ts';
import { servePostgrest } from './support/postgrest.ts';
import { signedIn } from './support/supabase.ts';

// Resident House, Diary and Today from the house (M4). Fixed clock: 8:30am, Wednesday 3 March 2027.

test('People shows her resident tutor and the staff', async ({ page }) => {
  await openAt(page, houseDb(), '/house');
  await expect(page.getByRole('region', { name: 'Yours' })).toContainText('Tess Tutor');
  await expect(page.getByRole('region', { name: 'Staff' })).toContainText('Dee Dean');
  await expect(page.getByRole('region', { name: 'Staff' })).toContainText('Dean of College');
});

test('Who to ask: the UNSW portal is a link out, and staff are messaged in the app', async ({ page }) => {
  const db = houseDb();
  await openAt(page, db, '/house');
  await page.getByRole('group', { name: 'House' }).getByRole('button', { name: 'Who to ask' }).click();
  const portal = page.getByRole('link', { name: 'UNSW portal' });
  await expect(portal).toHaveAttribute('href', 'https://unsw.caseiq.app/portal');
  await expect(portal).toHaveAttribute('target', '_blank');
  await page.getByRole('button', { name: /The car, a formal matter/ }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel('Your message, for Dee').fill('Could I take the car on Friday?');
  await sheet.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText('Sent to the office, for Dee.')).toBeVisible();
  expect(db.calls.find((c) => c.method === 'POST' && c.path === 'requests')?.body).toMatchObject({
    kind: 'other',
    route_to: 'admin',
    subject: 'For Dee Dean',
    body: 'Could I take the car on Friday?',
  });
  // Nothing about misconduct is ever sent or stored by the app.
  expect(
    db.calls.filter((c) => c.method !== 'GET').every((c) => !JSON.stringify(c.body).includes('misconduct')),
  ).toBe(true);
});

// Hard boundary 1: how she is never goes through the app, so that row offers nothing to send.
test('Who to ask: how she is goes to the dean in person, never through the app', async ({ page }) => {
  const db = houseDb();
  await openAt(page, db, '/house');
  await page.getByRole('group', { name: 'House' }).getByRole('button', { name: 'Who to ask' }).click();
  const row = page
    .getByText('Anything about how you are')
    .locator('xpath=ancestor::*[contains(@class,"border-b") or self::li][1]');
  await expect(
    page.getByText('Talk to the dean, Dee Dean, in person. Nothing about it goes through this app.'),
  ).toBeVisible();
  await expect(row.getByRole('button')).toHaveCount(0);
  await expect(row.getByRole('link')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Call 000' })).toHaveAttribute('href', 'tel:000');
});

test('Guides: settling in is ticked off, and an overdue guide says it may be out of date', async ({
  page,
}) => {
  const db = houseDb();
  await openAt(page, db, '/house');
  await page.getByRole('group', { name: 'House' }).getByRole('button', { name: 'Guides' }).click();
  await expect(page.getByRole('region', { name: 'Settling in: 1 of 2 still to do' })).toBeVisible();
  await page
    .getByRole('region', { name: /Settling in/ })
    .getByRole('button', { name: 'Done' })
    .click();
  expect(db.calls.find((c) => c.method === 'POST' && c.path === 'guide_ticks')?.body).toMatchObject({
    guide_id: 'g-meals',
  });
  await page.getByRole('button', { name: /Doors and the night phone/ }).click();
  await expect(page.getByRole('dialog')).toContainText('Some of it may be out of date.');
  await expect(page.getByRole('dialog').getByRole('listitem')).toHaveText([
    'Ring the night phone',
    'Never reception',
  ]);
});

test('Laundry late in the evening opens on tomorrow, not on a day with every slot gone', async ({ page }) => {
  const db = houseDb();
  await page.clock.setFixedTime(new Date('2027-03-03T11:40:00Z')); // 10:40pm in Sydney
  await signedIn(page);
  await servePostgrest(page, db);
  await page.goto('/house');
  await page.getByRole('group', { name: 'House' }).getByRole('button', { name: 'Laundry' }).click();
  await expect(
    page.getByRole('group', { name: 'Day' }).getByRole('button', { name: 'Thu 4 Mar' }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(
    page.getByRole('group', { name: 'Slots' }).getByRole('button', { name: '08:00, free' }),
  ).toBeEnabled();
});

test('Laundry: taken slots show who has them; she books a run of slots', async ({ page }) => {
  const db = houseDb();
  await openAt(page, db, '/house');
  await page.getByRole('group', { name: 'House' }).getByRole('button', { name: 'Laundry' }).click();
  const slots = page.getByRole('group', { name: 'Slots' });
  await expect(slots.getByRole('button', { name: '10:00, taken by Bea' })).toBeDisabled();
  await expect(slots.getByRole('button', { name: '08:00, gone' })).toBeDisabled();
  await slots.getByRole('button', { name: '11:00, free' }).click();
  await slots.getByRole('button', { name: '12:00, free' }).click();
  await expect(page.getByText('Washer, Wed 3 Mar, 11am to 12:30pm.')).toBeVisible();
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByText('Booked. It is in your diary and on Today.')).toBeVisible();
  expect(db.calls.find((c) => c.method === 'POST' && c.path === 'laundry_bookings')?.body).toMatchObject({
    machine: 'washer',
    on_date: '2027-03-03',
    starts_at: '11:00',
    ends_at: '12:30',
  });
  // Giving a booking up asks first (003 §6: it frees the slot for everyone else).
  await page.getByRole('region', { name: 'Your bookings' }).getByRole('button', { name: 'Cancel' }).click();
  const ask = page.getByRole('dialog', { name: 'Give up this slot?' });
  await ask.getByRole('button', { name: 'Give it up' }).click();
  await expect(page.getByText('Released. Anyone can take it now.')).toBeVisible();
  expect(db.calls.some((c) => c.method === 'DELETE' && c.path === 'laundry_bookings')).toBe(true);
});

test('Birthdays: she takes a cake, one person per cake', async ({ page }) => {
  const db = houseDb();
  await openAt(page, db, '/house');
  await page.getByRole('group', { name: 'House' }).getByRole('button', { name: 'Birthdays' }).click();
  const cleo = page.getByRole('region', { name: 'Coming up' });
  await cleo.getByRole('button', { name: "I'll do the cake" }).last().click();
  await page.getByRole('button', { name: "I'll do it" }).click();
  await expect(page.getByText('You have the cake.').first()).toBeVisible();
  expect(db.calls.find((c) => c.path === 'rpc/take_cake')?.body).toEqual({ birthday_person: 'p-cleo' });
});

test('Diary: she says she is going, and can take her diary to her own calendar', async ({ page }) => {
  const db = houseDb();
  await openAt(page, db, '/diary');
  await page.locator('[data-day="2027-03-05"]').click();
  await page
    .getByRole('region', { name: 'On this day' })
    .getByRole('button', { name: /Formal dinner/ })
    .click();
  await page.getByRole('dialog').getByRole('button', { name: "I'm going" }).click();
  await expect(page.getByText('You are going. It is in your diary.')).toBeVisible();
  expect(db.calls.find((c) => c.method === 'POST' && c.path === 'rsvps')?.body).toMatchObject({
    event_id: 'e-formal',
    response: 'yes',
  });
  await page.keyboard.press('Escape');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: /Add my diary to my calendar/ }).click();
  expect((await download).suggestedFilename()).toBe('creston-my-diary.ics');
});

test('Today: the birthday, her laundry and live notices; opening a notice marks it read', async ({
  page,
}) => {
  const db = houseDb({
    laundry_bookings: [
      {
        id: 'l-ana',
        person_id: '30000000-0000-4000-8000-000000000001',
        machine: 'dryer',
        on_date: '2027-03-03',
        starts_at: '18:00:00',
        ends_at: '19:00:00',
      },
    ],
  });
  await openAt(page, db, '/today');
  await expect(page.getByText("It is Bea's birthday today")).toBeVisible();
  await expect(page.getByRole('region', { name: 'Your day' })).toContainText('Dryer');
  const notices = page.getByRole('region', { name: 'Notices' });
  await expect(notices).toContainText('Hot water off on Thursday');
  await expect(notices).not.toContainText('An old notice');
  await notices.getByRole('button', { name: /Hot water off/ }).click();
  await expect(page.getByRole('dialog')).toContainText('Between 7am and 11am.');
  await expect.poll(() => db.calls.some((c) => c.method === 'POST' && c.path === 'notice_reads')).toBe(true);
});
