import { expect, test, type Page } from '@playwright/test';
import { NOW } from './support/meals.ts';
import { signedIn } from './support/supabase.ts';
import { openedFromHomeScreen } from './support/device.ts';
import { servePostgrest, type FakeDb } from './support/postgrest.ts';
import { houseDb } from './support/house.ts';
import { KEEPER, OFFICE } from './support/duties.ts';
import { onPhone, recordOf } from './support/tables.ts';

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

/** Picks one line in one of the app's own dropdowns. */
async function pick(page: Page, dropdown: string | RegExp, option: string) {
  await page.getByRole('button', { name: dropdown }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
}
const segment = (page: Page, name: string) =>
  page.getByRole('group', { name: 'House' }).getByRole('button', { name, exact: true }).click();

// The prototype's six parts (`StaffHouse`) folded into four that fit a phone (11 Dec): People
// (residents, then staff and roles), Notices, Guides (with settling in) and Rules.
test('House has four parts, opening on the residents table', async ({ page }) => {
  await openAs(page, staffDb(), OFFICE, '/house');
  await expect(page.getByRole('group', { name: 'House' }).getByRole('button')).toHaveText([
    'People',
    'Notices',
    'Guides',
    'Rules',
  ]);
  if (!onPhone()) {
    await expect(page.getByRole('table', { name: 'Residents' }).getByRole('columnheader')).toHaveText([
      'Name',
      'Room',
      'Corridor',
      'Resident tutor',
      'Status',
    ]);
  }
  const bea = recordOf(page, 'Residents', /Bea Test/);
  await expect(bea).toContainText('12');
  // On a phone only the unusual status shows: "here" is what most would say.
  if (onPhone()) await expect(bea).not.toContainText('Here');
  else await expect(bea).toContainText('Here');
  // Invited, not signed in yet.
  await expect(recordOf(page, 'Residents', /Cleo Test/)).toContainText('Invited');
  // Ana lives on North Wing, whose resident tutor is Tess (the tutor shows on a computer).
  await expect(recordOf(page, 'Residents', /Ana Test/)).toContainText('North Wing');
  if (!onPhone()) await expect(recordOf(page, 'Residents', /Ana Test/)).toContainText('Tess Tutor');
  // Nothing on the page scrolls sideways.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('Admit someone invites a resident; Add someone invites staff', async ({ page }) => {
  const db = staffDb();
  await openAs(page, db, OFFICE, '/house');
  await page.getByRole('button', { name: 'Admit someone' }).click();
  const sheet = page.getByRole('dialog', { name: 'Admit a resident' });
  // Only a resident can be admitted from here: nothing to choose.
  await expect(sheet.getByRole('group', { name: 'Kind' })).toHaveCount(0);
  await sheet.getByLabel('Full name, as on the college record').fill('Nina New');
  await sheet.getByLabel('Email').fill('Nina@Example.test');
  await sheet.getByRole('button', { name: 'Invite' }).click();
  await expect(page.getByText('Invited. She can sign in with her email now.')).toBeVisible();
  expect(db.calls.find((c) => c.path === 'rpc/invite_member')?.body).toEqual({
    email: 'nina@example.test',
    full_name: 'Nina New',
    kind: 'resident',
  });

  // Staff and roles sit under the residents, in the same part.
  await page.getByRole('button', { name: 'Add someone' }).click();
  const team = page.getByRole('dialog', { name: 'Add someone to the team' });
  await expect(team.getByRole('group', { name: 'Kind' }).getByRole('button')).toHaveText([
    'Office',
    'Housekeeping',
    'Cook',
    'House Committee',
  ]);
  await team.getByRole('group', { name: 'Kind' }).getByRole('button', { name: 'Housekeeping' }).click();
  await team.getByLabel('Full name, as on the college record').fill('Hope Keeper');
  await team.getByLabel('Email').fill('hope@example.test');
  await team.getByRole('button', { name: 'Invite' }).click();
  await expect(page.getByText('Invited. She can sign in with her email now.')).toBeVisible();
  expect(db.calls.filter((c) => c.path === 'rpc/invite_member')[1]?.body).toMatchObject({
    kind: 'housekeeping',
  });
});

test('Staff and roles shows who holds each role and the team as a table', async ({ page }) => {
  await openAs(page, staffDb(), OFFICE, '/house/team');
  const roles = page.getByRole('region', { name: 'Who holds what' });
  await expect(roles).toContainText('Resident tutorTess Tutor · North Wing');
  await expect(recordOf(page, 'The team', /Hana Keeper/)).toContainText('Housekeeping');
  await expect(recordOf(page, 'The team', /Ana Test/)).toHaveCount(0);
});

test('marking someone as left asks first, then ends her access', async ({ page }) => {
  const db = staffDb();
  await openAs(page, db, OFFICE, '/house');
  await recordOf(page, 'Residents', /Bea Test/).click();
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

test('the office posts a notice that comes down on a date picked from a dropdown', async ({ page }) => {
  const db = staffDb();
  await openAs(page, db, OFFICE, '/house');
  await segment(page, 'Notices');
  await expect(page.getByRole('region', { name: 'On the board now' })).toContainText(
    'Hot water off on Thursday',
  );
  await page.getByRole('button', { name: 'Post a notice' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel('Title').fill('Formal dinner seating is up');
  await pick(page, /^Comes down at the end of/, 'Fri 12 Mar');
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

test('a notice on the board can be edited, and taking it down asks first', async ({ page }) => {
  const db = staffDb();
  await openAs(page, db, OFFICE, '/house/notices');
  const board = page.getByRole('region', { name: 'On the board now' });
  await board
    .getByRole('button', { name: /^Edit / })
    .first()
    .click();
  const sheet = page.getByRole('dialog', { name: 'Edit notice' });
  await sheet.getByLabel('Title').fill('Hot water off on Friday');
  await sheet.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Saved.')).toBeVisible();
  expect(db.calls.find((c) => c.method === 'PATCH' && c.path === 'notices')?.body).toMatchObject({
    title: 'Hot water off on Friday',
  });
  const before = db.calls.filter((c) => c.method === 'PATCH' && c.path === 'notices').length;
  await board
    .getByRole('button', { name: /^Take down / })
    .first()
    .click();
  const ask = page.getByRole('dialog', { name: 'Take it down?' });
  await expect(ask).toContainText('It comes off every Today screen straight away.');
  expect(db.calls.filter((c) => c.method === 'PATCH' && c.path === 'notices')).toHaveLength(before);
  await ask.getByRole('button', { name: 'Take it down' }).click();
  await expect(page.getByText('Taken down.')).toBeVisible();
});

test('Overview, Post a notice opens the form straight away', async ({ page }) => {
  const db = staffDb();
  db.rpc.kitchen_residents = () => [];
  db.rpc.kitchen_marks = () => [];
  await openAs(page, db, OFFICE, '/overview');
  await page
    .getByRole('region', { name: 'Quick things' })
    .getByRole('button', { name: /Post a notice/ })
    .click();
  await expect(page).toHaveURL(/\/house$/);
  await expect(page.getByRole('dialog', { name: 'Post a notice' })).toBeVisible();
});

test('a house rule is a dropdown at the end of its row; the database decides if it is allowed', async ({
  page,
}) => {
  const db = staffDb();
  db.tables.settings = [...db.tables.settings!, { key: 'guest.notice_days', value: 1, description: null }];
  await openAs(page, db, OFFICE, '/house/rules');
  await expect(page.getByRole('region', { name: 'Meal deadlines' })).toContainText('Packed lunch');
  await pick(page, /^Guest notice/, '3 days before');
  await expect(page.getByText('Changed. It applies everywhere now.')).toBeVisible();
  expect(db.calls.find((c) => c.method === 'PATCH' && c.path === 'settings')?.body).toEqual({ value: 3 });
  db.refuse = (table, method) =>
    table === 'settings' && method === 'PATCH'
      ? 'Guest notice must be a whole number of days, 0 to 30'
      : null;
  await pick(page, /^Guest notice/, 'Week before');
  await expect(page.getByText('Guest notice must be a whole number of days, 0 to 30.')).toBeVisible();
});

test('a meal deadline changes its day and its time separately', async ({ page }) => {
  const db = staffDb();
  await openAs(page, db, OFFICE, '/house/rules');
  await pick(page, /^Dinner closes at/, '10am');
  await expect(page.getByText('Changed. It applies everywhere now.')).toBeVisible();
  const sent = db.calls.find((c) => c.method === 'PATCH' && c.path === 'settings')?.body as {
    value: { days_before: number; at: string };
  };
  expect(sent.value.at).toBe('10:00');
  expect(typeof sent.value.days_before).toBe('number');
});

test('Guides: one past its review date sits under Needs review, with Still right and Edit', async ({
  page,
}) => {
  const db = staffDb();
  await openAs(page, db, OFFICE, '/house/guides');
  const review = page.getByRole('region', { name: 'Needs review' });
  await expect(review).toContainText('Doors and the night phone');
  await review.getByRole('button', { name: 'Doors and the night phone is still right' }).click();
  await expect(page.getByText('Marked as current.')).toBeVisible();
  // Six months from 3 March 2027.
  expect(db.calls.find((c) => c.method === 'PATCH' && c.path === 'guides')?.body).toEqual({
    review_due_on: '2027-08-30',
  });
  await expect(
    page.getByRole('region', { name: 'All guides' }).getByRole('button', { name: 'Write a new one' }),
  ).toBeVisible();
});

test('Settling in: the list every new resident gets, and how the intake is going', async ({ page }) => {
  const db = staffDb();
  await openAs(page, db, OFFICE, '/house/settling');
  const list = page.getByRole('region', { name: 'The list every new resident gets' });
  await expect(list).toContainText('Set your usual week');
  await expect(recordOf(page, 'Settling in progress', /Ana Test/)).toContainText('1 of 2');
  await list.getByRole('button', { name: 'Remove Set your usual week' }).click();
  await page
    .getByRole('dialog', { name: 'Remove this step?' })
    .getByRole('button', { name: 'Remove it' })
    .click();
  await expect(page.getByText('Removed from the list. The guide itself stays under Guides.')).toBeVisible();
  expect(db.calls.find((c) => c.method === 'PATCH' && c.path === 'guides')?.body).toEqual({
    settling_task: false,
  });
});

test('the office puts on an event, picking the day and the time from dropdowns', async ({ page }) => {
  const db = staffDb();
  await openAs(page, db, OFFICE, '/schedule');
  await page.getByRole('group', { name: 'Schedule' }).getByRole('button', { name: 'Events' }).click();
  await page.getByRole('button', { name: 'Add an event' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel('Title').fill('Creston Lecture');
  await pick(page, /^Day:/, 'Wed 17 Mar');
  await pick(page, /^Starts:/, '7:30pm');
  await sheet.getByLabel('Where').fill('Common room');
  await sheet.getByRole('switch', { name: 'Ask who is coming' }).click();
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('It is in every diary.')).toBeVisible();
  expect(db.calls.find((c) => c.method === 'POST' && c.path === 'events')?.body).toMatchObject({
    title: 'Creston Lecture',
    starts_at: '2027-03-17T08:30:00.000Z',
    location: 'Common room',
    rsvp_required: true,
  });
});

// Prototype `StaffEvents`: the birthday nobody has the cake for is the one that gets missed.
test('the office puts one named person on a birthday cake, and can take her off', async ({ page }) => {
  const db = staffDb();
  await openAs(page, db, OFFICE, '/schedule/events');
  const missing = page.getByRole('region', { name: 'Birthdays with nobody on the cake' });
  await expect(missing).toContainText('No cake yet');
  const who = (await missing.getByRole('button').first().getAttribute('aria-label'))!;
  const birthdayGirl = who.replace(/^Cake for /, '').replace(/:.*$/, '');
  await missing.getByRole('button').first().click();
  const options = page.getByRole('listbox').getByRole('option');
  // She is never offered her own cake.
  await expect(options.filter({ hasText: birthdayGirl })).toHaveCount(0);
  await options.first().click();
  await expect(page.getByText(/is on it and has been told\.$/)).toBeVisible();
  const sent = db.calls.find((c) => c.method === 'POST' && c.path === 'assignments')?.body as Record<
    string,
    unknown
  >;
  expect(sent).toMatchObject({ duty_type_id: 't-cake' });
  expect(sent.about_person_id).not.toBe(sent.person_id);
  expect(sent.published_at).toBeTruthy();
  const coming = page.getByRole('region', { name: 'Birthdays coming up' });
  await coming.getByRole('button', { name: /^Take .* off the cake/ }).click();
  await expect(page.getByText('Taken off.')).toBeVisible();
  expect(db.calls.some((c) => c.method === 'DELETE' && c.path === 'assignments')).toBe(true);
});

test('the office reads the laundry list but cannot free a slot (housekeeping does, 003)', async ({
  page,
}) => {
  const db = staffDb();
  db.tables.laundry_bookings = [
    {
      id: 'l-bea',
      person_id: 'p-bea',
      machine: 'washer',
      on_date: '2027-03-03',
      starts_at: '10:00:00',
      ends_at: '11:00:00',
    },
  ];
  await openAs(page, db, OFFICE, '/schedule/laundry');
  const today = page.getByRole('region', { name: 'Today' });
  await expect(today).toContainText('Bea TestWasher, until 11am');
  await expect(today.getByRole('button')).toHaveCount(0);
});

test('the committee posts to the board but cannot mark a notice important', async ({ page }) => {
  const db = staffDb();
  await openAs(page, db, COMMITTEE, '/board');
  await page.getByRole('button', { name: 'Post a notice' }).click();
  await expect(page.getByRole('dialog').getByRole('switch', { name: 'Important' })).toHaveCount(0);
});

test('housekeeping posts notices from House care', async ({ page }) => {
  await openAs(page, staffDb(), KEEPER, '/house-care');
  await page.getByRole('group', { name: 'House care' }).getByRole('button', { name: 'Notices' }).click();
  await page.getByRole('button', { name: 'Post a notice' }).click();
  await expect(page.getByRole('dialog').getByRole('switch', { name: 'Important' })).toBeVisible();
});

// Prototype `Overview`: five numbers, what is hers, what nobody has picked up, what nobody owns.
test('the office overview has the five numbers and the three lists, each row opening its screen', async ({
  page,
}) => {
  const db = staffDb();
  db.tables.assignments = db.tables.assignments!.filter((a) => a.id !== 'd-bea-night');
  db.rpc.kitchen_residents = () => [];
  db.rpc.kitchen_marks = () => [];
  await openAs(page, db, OFFICE, '/overview');
  await expect(page.getByText('yours to answer')).toBeVisible();
  await expect(page.getByText('nobody has picked up')).toBeVisible();
  await expect(page.getByText("gaps in this week's roster")).toBeVisible();
  await expect(page.getByText('have not set up their meals')).toBeVisible();
  await expect(page.getByText('guides out of date')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Yours' })).toContainText(
    'You have not taken anything on. Pick something up below.',
  );
  await expect(page.getByRole('region', { name: 'Not taken yet' })).toContainText('Cover for Reception');
  const look = page.getByRole('region', { name: 'Nobody owns these, so somebody should look' });
  await expect(look).toContainText('Night phoneWed 3 Mar, nobody on it');
  await expect(look).toContainText('1 not signed in');
  await expect(look).toContainText('Doors and the night phoneReview due');
  await look.getByRole('button', { name: /Doors and the night phone/ }).click();
  await expect(page).toHaveURL(/\/house$/);
  await expect(page.getByRole('region', { name: 'Needs review' })).toBeVisible();
});

test('an Overview row opens that request, not just the list', async ({ page }) => {
  const db = staffDb();
  db.rpc.kitchen_residents = () => [];
  db.rpc.kitchen_marks = () => [];
  await openAs(page, db, OFFICE, '/overview');
  await page
    .getByRole('region', { name: 'Not taken yet' })
    .getByRole('button', { name: /Cover for Reception/ })
    .click();
  await expect(page).toHaveURL(/\/requests$/);
  await expect(page.getByRole('dialog')).toContainText('Cover for Reception');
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
    .getByRole('checkbox', { name: 'Keys' })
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

// M5: photos wait for the office; the committee's Google Calendar.

test('photos wait on Overview; Approve puts one up, Not this one asks first', async ({ page }) => {
  const db = staffDb();
  db.tables.photo_queue = [
    {
      id: 'q-bea',
      person_id: 'p-bea',
      storage_path: 'p-bea/11111111-1111-4111-8111-111111111111.jpg',
      submitted_at: '2027-03-03T08:00:00Z',
      status: 'pending',
    },
  ];
  db.rpc.review_photo = (args) => {
    if (args.approve) db.tables.photo_queue = [];
    return null;
  };
  db.rpc.kitchen_residents = () => [];
  db.rpc.kitchen_marks = () => [];
  await page.route('https://test-project.supabase.test/storage/v1/object/sign/profile-photos', (route) =>
    route.fulfill({ status: 200, json: [] }),
  );
  await openAs(page, db, OFFICE, '/overview');
  const photos = page.getByRole('region', { name: 'Photos waiting on you' });
  await expect(photos).toContainText('Bea Test');
  await expect(photos).toContainText('Nobody in the house can see it yet.');
  await photos.getByRole('button', { name: 'Do not use the photo of Bea Test' }).click();
  const ask = page.getByRole('dialog', { name: 'Not approve this photo?' });
  await expect(ask).toContainText('She is never told why this one failed.');
  expect(db.calls.some((c) => c.path === 'rpc/review_photo')).toBe(false);
  await ask.getByRole('button', { name: 'Close' }).click();
  await photos.getByRole('button', { name: 'Approve the photo of Bea Test' }).click();
  await expect(page.getByText('Approved. The house sees it now.')).toBeVisible();
  expect(db.calls.find((c) => c.path === 'rpc/review_photo')?.body).toEqual({
    queued: 'q-bea',
    approve: true,
  });
  await expect(photos).toHaveCount(0);
});

test('the committee links its Google Calendar; the address is checked and never shown again', async ({
  page,
}) => {
  const db = staffDb();
  let linked = false;
  db.rpc.calendar_status = () => [{ linked, pulled_at: null, pull_result: null }];
  db.rpc.set_calendar_address = () => {
    linked = true;
    return null;
  };
  // Its own tab, as the prototype has it: one connection card, the steps inside the window (13 Dec).
  await openAs(page, db, COMMITTEE, '/google-calendar');
  const cal = page.getByRole('region', { name: 'Google Calendar' });
  await expect(cal).toContainText('Not linked');
  await expect(cal).toContainText('Read only: nothing is written back');
  await cal.getByRole('button', { name: 'Link Google Calendar' }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByRole('link', { name: 'Open Google Calendar settings' })).toHaveAttribute(
    'href',
    'https://calendar.google.com/calendar/r/settings',
  );
  // One step per screen (13 Dec): open it, find the calendar, then paste.
  await expect(sheet).toContainText('Step 1 of 3');
  await sheet.getByRole('button', { name: 'It is open' }).click();
  await expect(sheet).toContainText('Settings for my calendars');
  await sheet.getByRole('button', { name: 'I see it' }).click();
  await expect(sheet).toContainText('Step 3 of 3');
  const field = sheet.getByLabel('Secret address in iCal format');
  await field.fill('https://example.test/calendar.ics');
  await expect(sheet).toContainText('That is not the secret address.');
  await expect(sheet.getByRole('button', { name: 'Link', exact: true })).toBeDisabled();
  const address =
    'https://calendar.google.com/calendar/ical/test%40group.calendar.google.com/private-0123abcd/basic.ics';
  await field.fill(address);
  await expect(sheet).toContainText('That is the right kind of address.');
  await sheet.getByRole('button', { name: 'Link', exact: true }).click();
  await expect(page.getByText('Linked. Its events arrive within the hour.')).toBeVisible();
  expect(db.calls.find((c) => c.path === 'rpc/set_calendar_address')?.body).toEqual({ address });
  await expect(cal).toContainText('Linked');
  await expect(cal).toContainText('Read for the first time within the hour.');
  await expect(page.getByText('private-0123abcd')).toHaveCount(0);
});

test('a calendar Google stops serving shows as not reading, with what Google said', async ({ page }) => {
  const db = staffDb();
  db.rpc.calendar_status = () => [
    { linked: true, pulled_at: '2027-03-03T08:00:00Z', pull_result: 'Google answered 404' },
  ];
  await openAs(page, db, COMMITTEE, '/google-calendar');
  const cal = page.getByRole('region', { name: 'Google Calendar' });
  await expect(cal).toContainText('Not reading');
  await expect(cal).toContainText('Google said: Google answered 404.');
  await expect(cal).toContainText('Last read Wed 3 Mar, 7pm');
  await expect(cal.getByRole('button', { name: 'Unlink' })).toBeVisible();
});

test('an all day event from Google Calendar shows as all day, not at midnight', async ({ page }) => {
  const db = staffDb();
  db.rpc.calendar_status = () => [];
  db.tables.events = [
    {
      id: 'e-retreat',
      title: 'Retreat',
      details: null,
      location: null,
      starts_at: '2027-03-09T13:00:00Z',
      ends_at: null,
      all_day: true,
      rsvp_required: false,
      source: 'google',
      created_by: null,
    },
  ];
  await openAs(page, db, OFFICE, '/schedule');
  await page.getByRole('group', { name: 'Schedule' }).getByRole('button', { name: 'Events' }).click();
  const row = recordOf(page, 'The programme', /Retreat/);
  await expect(row).toContainText('from Google Calendar');
  await expect(row).toContainText('All day');
  await expect(row).not.toContainText('00:00');
});

// 003 §5 [C]: housekeeping can free a laundry slot. It asks first and says she is not told.
test('housekeeping frees a laundry slot from House care', async ({ page }) => {
  const db = staffDb();
  db.tables.laundry_bookings = [
    {
      id: 'l-bea',
      person_id: 'p-bea',
      machine: 'washer',
      on_date: '2027-03-03',
      starts_at: '10:00:00',
      ends_at: '11:00:00',
    },
  ];
  await openAs(page, db, KEEPER, '/house-care');
  await page.getByRole('group', { name: 'House care' }).getByRole('button', { name: 'Laundry' }).click();
  const today = page.getByRole('region', { name: 'Today' });
  await expect(today).toContainText('Bea TestWasher, until 11am');
  await today.getByRole('button', { name: 'Free the washer slot of Bea Test' }).click();
  const confirm = page.getByRole('dialog');
  await expect(confirm).toContainText('The app does not tell her, so let her know.');
  await confirm.getByRole('button', { name: 'Free it' }).click();
  await expect(page.getByText('Freed. Anyone can book it now.')).toBeVisible();
  expect(db.calls.some((c) => c.method === 'DELETE' && c.path === 'laundry_bookings')).toBe(true);
  await expect(page.getByText('Nobody has booked a machine.')).toBeVisible();
});
