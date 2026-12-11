import { expect, test, type Page } from '@playwright/test';
import { openAt } from './support/meals.ts';
import { houseDb } from './support/house.ts';
import { dutyDb, OFFICE } from './support/duties.ts';
import { signedIn } from './support/supabase.ts';
import { openedFromHomeScreen } from './support/device.ts';
import { servePostgrest, type FakeDb } from './support/postgrest.ts';
import { NOW } from './support/meals.ts';

// Resident review of 11 December 2026 (change record 007). Fixed clock: 8:30am, 3 March 2027.

const window = (page: Page) => page.getByRole('dialog');

test('a window never moves under her finger: what she taps stays where it was', async ({ page }) => {
  await openAt(page, houseDb(), '/meals');
  await page.locator('[data-dayrow]').nth(1).click();
  const option = window(page).getByRole('button', { name: /No breakfast/ });
  await expect(option).toBeVisible();
  await page.waitForTimeout(350); // let the window finish opening
  const before = (await option.boundingBox())!.y;
  // Choosing it adds "Changed for this day" under the breakfast choices.
  await option.click();
  await expect(
    window(page)
      .getByText(/Go back to my usual week/)
      .first(),
  ).toBeVisible();
  const after = (await option.boundingBox())!.y;
  expect(Math.abs(after - before)).toBeLessThan(1);
  // and what appeared is marked for a moment, so she notices it.
  await expect(window(page).locator('.just-added').first()).toBeVisible();
});

test('a resident tutor who shares her contact can be emailed, called or texted from her card', async ({
  page,
}) => {
  const db = houseDb();
  db.rpc.house_contacts = () => [{ person_id: 'p-tess', email: 'tess@example.test', mobile: '+61400000003' }];
  await openAt(page, db, '/house');
  await page
    .getByRole('region', { name: 'Yours' })
    .getByRole('button', { name: /Tess Tutor/ })
    .click();
  const card = window(page);
  await expect(card.getByRole('button', { name: /Email.*tess@example.test/ })).toBeVisible();
  await expect(card.getByRole('button', { name: /Call/ })).toBeVisible();
  await expect(card.getByRole('button', { name: /Text/ })).toBeVisible();
});

test('without sharing, her card shows no contact details, only where to find her', async ({ page }) => {
  const db = houseDb();
  db.rpc.house_contacts = () => [];
  await openAt(page, db, '/house');
  await page
    .getByRole('region', { name: 'Yours' })
    .getByRole('button', { name: /Tess Tutor/ })
    .click();
  await expect(window(page)).toContainText('Find Tess in person.');
  await expect(window(page).getByRole('button', { name: /Email|Call|Text/ })).toHaveCount(0);
});

test('an event says how to book or pay elsewhere, the reply-by date and who to ask', async ({ page }) => {
  const db = houseDb();
  Object.assign(
    db.tables.events!.find((e) => e.id === 'e-formal')!,
    {
      more_url: 'https://www.trybooking.com/formal',
      more_label: 'Book a place',
      reply_by: '2027-03-04',
      organiser_id: 'p-bea',
    },
  );
  await openAt(page, db, '/diary');
  await page.locator('[data-day="2027-03-05"]').click();
  await page
    .getByRole('region', { name: 'On this day' })
    .getByRole('button', { name: /Formal dinner/ })
    .click();
  const sheet = window(page);
  await expect(sheet.getByRole('button', { name: /Book a place.*trybooking.com/ })).toBeVisible();
  await expect(sheet).toContainText('Reply byThu 4 Mar');
  await expect(sheet).toContainText('Who to askBea Test');
});

test('feedback on a meal: the day from a dropdown going back two weeks, the meal from three', async ({
  page,
}) => {
  const db = dutyDb({ requests: [] });
  await openAt(page, db, '/help/meal');
  const sheet = window(page);
  await expect(sheet.getByRole('button', { name: 'Which day' })).toContainText('Today');
  await sheet.getByRole('button', { name: 'Which day' }).click();
  const days = page.getByRole('option');
  await expect(days).toHaveCount(14);
  await expect(days.first()).toHaveText('Today');
  await expect(days.nth(1)).toHaveText('Yesterday');
  await days.nth(1).click();
  await expect(sheet.getByRole('group', { name: 'Which meal' }).getByRole('button')).toHaveText([
    'Breakfast',
    'Lunch',
    'Dinner',
  ]);
  await sheet.getByRole('group', { name: 'Which meal' }).getByRole('button', { name: 'Lunch' }).click();
  await sheet.getByLabel('What would you like to say?').fill('The soup was cold.');
  await sheet.getByRole('button', { name: 'Send' }).click();
  expect(db.calls.find((c) => c.method === 'POST' && c.path === 'requests')?.body).toMatchObject({
    kind: 'meal_feedback',
    subject: 'Lunch, Tue 2 Mar',
  });
});

test('on a phone, a settings section opens in place, and the rows above it do not move', async ({
  page,
}, info) => {
  test.skip(info.project.name === 'desktop', 'Phone layout');
  await openAt(page, houseDb(), '/settings');
  const nav = page.getByRole('navigation', { name: 'Settings' });
  const notes = nav.getByRole('button', { name: /^Notifications/ });
  const before = (await notes.boundingBox())!.y;
  await notes.click();
  await expect(notes).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('group', { name: 'Your choice' })).toBeVisible();
  expect(Math.abs((await notes.boundingBox())!.y - before)).toBeLessThan(1);
  // Still on Settings: nothing replaced the list.
  await expect(nav.getByRole('button', { name: /^Your details/ })).toBeVisible();
});

test('she can share her email and mobile with the house, and it is off until she does', async ({ page }) => {
  const db = houseDb();
  await openAt(page, db, '/settings');
  if (!(await page.getByLabel('Full name').isVisible()))
    await page.getByRole('button', { name: /^Your details/ }).click();
  const share = page.getByRole('switch', { name: 'Share my contact details' });
  await expect(share).toHaveAttribute('aria-checked', 'false');
  await share.click();
  await expect(share).toHaveAttribute('aria-checked', 'true');
  expect(db.calls.find((c) => c.method === 'PATCH' && c.path === 'person_details')?.body).toEqual({
    share_contact: true,
  });
});

async function openOffice(page: Page, db: FakeDb, path: string) {
  await openedFromHomeScreen(page);
  await page.clock.setFixedTime(NOW);
  await signedIn(page, OFFICE);
  await servePostgrest(page, db);
  await page.goto(path);
}

test('the office adds a booking link, a reply-by date and who to ask to an event', async ({ page }) => {
  const db = houseDb({ invitations: [] });
  await openOffice(page, db, '/schedule/events');
  await page.getByRole('button', { name: 'Add an event' }).click();
  const sheet = window(page);
  await sheet.getByLabel('Title').fill('Retreat day');
  await sheet.getByLabel('Link to book, pay or read more').fill('http://example.test/pay');
  await expect(sheet.getByText('It must start with https://')).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Save' })).toBeDisabled();
  await sheet.getByLabel('Link to book, pay or read more').fill('https://example.test/pay');
  await sheet.getByRole('button', { name: 'The link says' }).click();
  await page.getByRole('option', { name: 'Pay here' }).click();
  await sheet.getByRole('button', { name: 'Who to ask' }).click();
  await page.getByRole('option', { name: 'Bea Test' }).click();
  await sheet.getByRole('button', { name: 'Save' }).click();
  expect(db.calls.find((c) => c.method === 'POST' && c.path === 'events')?.body).toMatchObject({
    title: 'Retreat day',
    more_url: 'https://example.test/pay',
    more_label: 'Pay here',
    organiser_id: 'p-bea',
    reply_by: null,
  });
});
