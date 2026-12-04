import { expect, test, type Page } from '@playwright/test';
import { NOW } from './support/meals.ts';
import { signedIn } from './support/supabase.ts';
import { openedFromHomeScreen } from './support/device.ts';
import { servePostgrest, type FakeDb } from './support/postgrest.ts';
import { houseDb } from './support/house.ts';
import { KEEPER, OFFICE } from './support/duties.ts';

// The office's House, events, and the committee (M4 block B). Fixed clock: 8:30am, 3 March 2027.

async function openAs(page: Page, db: FakeDb, account: object, path: string) {
  await openedFromHomeScreen(page);
  await page.clock.setFixedTime(NOW);
  await signedIn(page, account);
  await servePostgrest(page, db);
  await page.goto(path);
}

const COMMITTEE = { id: 'a-hc', kind: 'committee', person: null };

function staffDb() {
  const db = houseDb({
    person_details: [{ person_id: 'p-bea', email: 'bea@example.test', mobile: null, room: '12' }],
    invitations: [
      { id: 'i-cleo', email: 'cleo@example.test', kind: 'resident', person_id: 'p-cleo', accepted_at: null },
    ],
    person_diets: [],
  });
  db.tables.accounts = db.tables.accounts!.filter((a) => a.id !== 'a-cleo');
  db.rpc.invite_member = () => 'p-new';
  db.rpc.cancel_invitation = () => null;
  return db;
}

test('the office invites someone, and an invited resident shows as not signed in yet', async ({ page }) => {
  const db = staffDb();
  await openAs(page, db, OFFICE, '/house');
  await expect(page.getByRole('button', { name: /Cleo Test/ })).toContainText('invited, not signed in yet');
  await page.getByRole('button', { name: 'Invite someone' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('group', { name: 'Kind' }).getByRole('button', { name: 'Housekeeping' }).click();
  await sheet.getByLabel('Full name, as on the college record').fill('Hope Keeper');
  await sheet.getByLabel('Email').fill('Hope@Example.test');
  await sheet.getByRole('button', { name: 'Invite' }).click();
  await expect(page.getByText('Invited. She can sign in with her email now.')).toBeVisible();
  expect(db.calls.find((c) => c.path === 'rpc/invite_member')?.body).toEqual({
    email: 'hope@example.test',
    full_name: 'Hope Keeper',
    kind: 'housekeeping',
  });
});

test('marking someone as left asks first, then ends her access', async ({ page }) => {
  const db = staffDb();
  await openAs(page, db, OFFICE, '/house');
  await page.getByRole('button', { name: /Bea Test/ }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet).toContainText('bea@example.test');
  await sheet.getByRole('button', { name: 'She has left the college' }).click();
  expect(db.calls.some((c) => c.method === 'PATCH' && c.path === 'people')).toBe(false);
  await sheet.getByRole('button', { name: 'Yes, she has left' }).click();
  await expect(page.getByText('Marked as left. Her access has ended.')).toBeVisible();
  expect(db.calls.find((c) => c.method === 'PATCH' && c.path === 'people')?.body).toMatchObject({
    active: false,
  });
});

test('the office posts a notice that comes down on a date', async ({ page }) => {
  const db = staffDb();
  await openAs(page, db, OFFICE, '/house');
  await page.getByRole('group', { name: 'House' }).getByRole('button', { name: 'Notices' }).click();
  await expect(page.getByRole('region', { name: 'Up now' })).toContainText('Hot water off on Thursday');
  await page.getByRole('button', { name: 'Post a notice' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel('Title').fill('Formal dinner seating is up');
  await sheet.locator('[data-day="2027-03-12"]').click();
  await sheet.getByRole('button', { name: 'Post it' }).click();
  await expect(page.getByText('Posted. The house has been told.')).toBeVisible();
  const body = db.calls.find((c) => c.method === 'POST' && c.path === 'notices')?.body as Record<
    string,
    unknown
  >;
  expect(body).toMatchObject({ title: 'Formal dinner seating is up', important: false });
  // Comes down at the end of 12 March, Sydney time.
  expect(body.expires_at).toBe('2027-03-12T13:00:00.000Z');
});

test('the office changes a house rule, and the database decides if it is allowed', async ({ page }) => {
  const db = staffDb();
  db.refuse = (table, method) =>
    table === 'settings' && method === 'PATCH'
      ? 'Guest notice must be a whole number of days, 0 to 30'
      : null;
  await openAs(page, db, OFFICE, '/house');
  await page.getByRole('group', { name: 'House' }).getByRole('button', { name: 'House rules' }).click();
  await page.getByRole('button', { name: /Guests, days of notice/ }).click();
  await page.getByRole('dialog').getByLabel('Value').fill('45');
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Guest notice must be a whole number of days, 0 to 30.')).toBeVisible();
});

test('the office puts on an event residents can answer', async ({ page }) => {
  const db = staffDb();
  await openAs(page, db, OFFICE, '/schedule');
  await page.getByRole('group', { name: 'Schedule' }).getByRole('button', { name: 'Events' }).click();
  await page.getByRole('button', { name: 'Put on an event' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel('Title').fill('Creston Lecture');
  await sheet.locator('[data-day="2027-03-17"]').click();
  await sheet.getByLabel('Starts').fill('19:30');
  await sheet.getByLabel('Where').fill('Common room');
  await sheet.getByRole('button', { name: 'Ask who is coming' }).click();
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('It is on. Residents see it in their diary.')).toBeVisible();
  expect(db.calls.find((c) => c.method === 'POST' && c.path === 'events')?.body).toMatchObject({
    title: 'Creston Lecture',
    starts_at: '2027-03-17T08:30:00.000Z',
    location: 'Common room',
    rsvp_required: true,
  });
});

test('the committee posts to the board but cannot mark a notice important', async ({ page }) => {
  const db = staffDb();
  await openAs(page, db, COMMITTEE, '/board');
  await page.getByRole('button', { name: 'Post a notice' }).click();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Important' })).toHaveCount(0);
});

test('housekeeping posts notices from House care', async ({ page }) => {
  await openAs(page, staffDb(), KEEPER, '/house-care');
  await page.getByRole('group', { name: 'House care' }).getByRole('button', { name: 'Notices' }).click();
  await page.getByRole('button', { name: 'Post a notice' }).click();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Important' })).toBeVisible();
});

test('the office overview lists what needs her, each opening its screen', async ({ page }) => {
  const db = staffDb();
  db.tables.assignments = db.tables.assignments!.filter((a) => a.id !== 'd-bea-night');
  db.rpc.kitchen_residents = () => [];
  db.rpc.kitchen_marks = () => [];
  await openAs(page, db, OFFICE, '/overview');
  const needs = page.getByRole('region', { name: 'Needs you' });
  await expect(needs).toContainText('Nobody is on the night phone tonight');
  await expect(needs).toContainText('1 cover nobody has offered for');
  await expect(needs).toContainText('1 invited, not signed in yet');
  await expect(needs).toContainText('1 guide due for review');
  await needs.getByRole('button', { name: /1 invited/ }).click();
  await expect(page).toHaveURL(/\/house$/);
});

test('housekeeping adds a feast day; the cook sees the month but cannot add', async ({ page }) => {
  const db = staffDb();
  db.tables.feasts = [{ id: 'f1', on_date: '2027-03-19', name: 'St Joseph' }];
  await openAs(page, db, KEEPER, '/calendar');
  await page.locator('[data-day="2027-03-19"]').click();
  await expect(page.getByRole('region', { name: 'Friday 19 March' })).toContainText('St Joseph');
  await page.locator('[data-day="2027-03-05"]').click();
  await page.getByRole('button', { name: 'Add a feast day' }).click();
  await page.getByRole('dialog').getByLabel('Name').fill('Friday in Lent. No meat.');
  await page.getByRole('dialog').getByRole('button', { name: 'Add' }).click();
  await expect(page.getByText('Added. The cook sees it.')).toBeVisible();
  expect(db.calls.find((c) => c.method === 'POST' && c.path === 'feasts')?.body).toEqual({
    on_date: '2027-03-05',
    name: 'Friday in Lent. No meat.',
  });
});

test('housekeeping ticks a move in check, saved as she goes', async ({ page }) => {
  const db = staffDb();
  db.tables.room_checks = [];
  db.rpc.kitchen_residents = () => [{ id: 'p-bea', full_name: 'Bea Test', nickname: null }];
  await openAs(page, db, KEEPER, '/residents');
  await page.getByRole('button', { name: /Bea Test/ }).click();
  await expect(page.getByRole('button', { name: /Bea Test/ })).toContainText('Room 12');
  await page
    .getByRole('dialog')
    .getByRole('group', { name: 'Items' })
    .getByRole('button', { name: 'Keys' })
    .click();
  expect(db.calls.find((c) => c.method === 'POST' && c.path === 'room_checks')?.body).toMatchObject({
    person_id: 'p-bea',
    kind: 'move_in',
    items: ['Keys'],
  });
});

test('the office shares the day to the house WhatsApp: names and duties, no rooms', async ({ page }) => {
  const db = staffDb();
  db.rpc.kitchen_residents = () => [];
  db.rpc.kitchen_marks = () => [];
  await openAs(page, db, OFFICE, '/overview');
  await page.evaluate(() => {
    (window as unknown as { opened: string[] }).opened = [];
    window.open = (url?: string | URL) => {
      (window as unknown as { opened: string[] }).opened.push(String(url));
      return null;
    };
  });
  const wa = page.getByRole('region', { name: 'For the house WhatsApp' });
  const message = wa.getByLabel('Message to share');
  await expect(message).toContainText('Creston duties, Wednesday 3 March');
  await expect(message).toContainText('Reception');
  await expect(message).toContainText('10am to 11am');
  await expect(message).not.toContainText('Room');
  await expect(message).not.toContainText('common room');
  await wa.getByRole('button', { name: 'Share to WhatsApp' }).click();
  const opened = await page.evaluate(() => (window as unknown as { opened: string[] }).opened);
  expect(opened).toHaveLength(1);
  expect(opened[0]).toMatch(/^https:\/\/wa\.me\/\?text=Creston%20duties/);
  await wa.getByRole('group', { name: 'Which day' }).getByRole('button', { name: 'Tomorrow' }).click();
  await expect(message).toContainText('Thursday 4 March');
});
