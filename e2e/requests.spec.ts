import { expect, test, type Page } from '@playwright/test';
import { NOW, openAt } from './support/meals.ts';
import { RESIDENT, signedIn } from './support/supabase.ts';
import { openedFromHomeScreen } from './support/device.ts';
import { servePostgrest, type FakeDb } from './support/postgrest.ts';
import { CLEO_COVER, dutyDb, KEEPER, OFFICE, request } from './support/duties.ts';

// Requests and Help (M3). Fixed clock: 8:30am on Wednesday 3 March 2027.

async function openAs(page: Page, db: FakeDb, account: object, path: string) {
  await openedFromHomeScreen(page);
  await page.clock.setFixedTime(NOW);
  await signedIn(page, account);
  await servePostgrest(page, db);
  await page.goto(path);
}

const offered = { ...CLEO_COVER, status: 'offered', covered_by_person_id: 'p-bea' };
const car = request({
  id: 'r-car',
  kind: 'car',
  subject: 'The car, Thu 4 Mar, 10:00 to 12:00',
  body: 'Retreat supplies',
});

test('the office confirms whoever offered, and the roster changes', async ({ page }) => {
  const db = dutyDb({ requests: [offered, car] });
  await openAs(page, db, OFFICE, '/requests');
  await expect(page.getByRole('heading', { name: '2 requests.' })).toBeVisible();
  await page.getByRole('button', { name: /Cover for Reception/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm Bea and update the roster' }).click();
  await expect(page.getByText('Confirmed. The roster now shows Bea, and both have been told.')).toBeVisible();
  expect(db.calls.find((c) => c.path === 'rpc/confirm_cover')?.body).toEqual({ request: CLEO_COVER.id });
});

test('staff take a request on, reply, and close it', async ({ page }) => {
  const db = dutyDb({ requests: [car] });
  await openAs(page, db, OFFICE, '/requests');
  await page.getByRole('button', { name: /The car/ }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet).toContainText('Retreat supplies');
  await sheet.getByRole('button', { name: 'Take it on' }).click();
  await expect(page.getByText('It is yours now.')).toBeVisible();
  expect(db.calls.find((c) => c.method === 'PATCH' && c.path === 'requests')?.body).toEqual({
    status: 'claimed',
    owner: OFFICE.id,
  });
  await sheet.getByLabel('Reply to Ana').fill('Yes, keys at reception.');
  await sheet.getByRole('button', { name: 'Done, close it' }).click();
  await expect(page.getByText('Closed. She has been told.')).toBeVisible();
  expect(db.calls.find((c) => c.method === 'POST' && c.path === 'request_messages')?.body).toMatchObject({
    body: 'Yes, keys at reception.',
    author: OFFICE.id,
  });
  expect(db.calls.filter((c) => c.method === 'PATCH').at(-1)?.body).toMatchObject({ status: 'done' });
});

test('housekeeping sees only her inbox', async ({ page }) => {
  const broken = request({
    id: 'r-broken',
    kind: 'broken',
    route_to: 'housekeeping',
    subject: 'Laundry: dryer stopped',
  });
  await openAs(page, dutyDb({ requests: [car, broken] }), KEEPER, '/requests');
  await expect(page.getByRole('heading', { name: 'One request.' })).toBeVisible();
  await expect(page.getByText('Laundry: dryer stopped')).toBeVisible();
  await expect(page.getByText('The car')).toHaveCount(0);
});

test('Help: she asks to use the car, and it goes to the office with her times', async ({ page }) => {
  const db = dutyDb({ requests: [] });
  await openAt(page, db, '/help');
  await expect(page.getByRole('heading', { name: 'What do you need?' })).toBeVisible();
  await page.getByRole('button', { name: /Can I use the car/ }).click();
  const sheet = page.getByRole('dialog');
  // Day and times are the app's own dropdowns now, as everywhere else (11 Dec).
  await expect(sheet.getByRole('button', { name: 'Which day' })).toContainText('Tomorrow');
  await sheet.getByRole('button', { name: 'From' }).click();
  await page.getByRole('option', { name: '09:00', exact: true }).click();
  await sheet.getByRole('button', { name: 'Back by' }).click();
  await page.getByRole('option', { name: '11:00', exact: true }).click();
  await sheet.getByLabel('What for').fill('Retreat supplies');
  await sheet.getByRole('button', { name: 'Ask' }).click();
  await expect(page.getByText('Asked. You will hear back in Help.')).toBeVisible();
  expect(db.calls.find((c) => c.method === 'POST' && c.path === 'requests')?.body).toMatchObject({
    kind: 'car',
    route_to: 'admin',
    created_by: RESIDENT.id,
    subject: 'The car, Thu 4 Mar, 09:00 to 11:00',
    body: 'Retreat supplies',
  });
  await expect(page.getByRole('heading', { name: 'One thing in progress.' })).toBeVisible();
});

test("Help: I can't do my duty leads straight to asking for cover", async ({ page }) => {
  await openAt(page, dutyDb(), '/help');
  await page.getByRole('button', { name: /I can't do my duty/ }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Kitchen shift/ })
    .click();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Ask for cover' })).toBeVisible();
});

test('Help: something broken goes to housekeeping, and staff replies show in her request', async ({
  page,
}) => {
  const db = dutyDb({
    requests: [
      request({
        id: 'r-b',
        kind: 'broken',
        route_to: 'housekeeping',
        subject: 'My room: blind is stuck',
        status: 'claimed',
        owner: 'a-hk',
      }),
    ],
    request_messages: [
      {
        id: 'm1',
        request_id: 'r-b',
        author: 'a-hk',
        body: 'Coming this afternoon.',
        created_at: '2027-03-02T23:00:00Z',
      },
    ],
  });
  await openAt(page, db, '/help');
  await page.getByRole('button', { name: /My room: blind is stuck/ }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet).toContainText('Hana Keeper');
  await expect(sheet).toContainText('Coming this afternoon.');
  await expect(sheet.getByLabel('Add something')).toBeVisible();
});

test('the bell counts what is new; opening one marks it read and goes where it points', async ({ page }) => {
  const db = dutyDb({
    notifications: [
      {
        id: 'n1',
        kind: 'cover_requested',
        title: 'Someone needs cover',
        body: 'Reception, Thursday 4 March.',
        link_path: '/today',
        created_at: '2027-03-02T20:00:00Z',
        read_at: null,
      },
      {
        id: 'n2',
        kind: 'roster_changed',
        title: 'Roster published',
        body: 'Your duties are on Today.',
        link_path: '/today',
        created_at: '2027-03-01T20:00:00Z',
        read_at: '2027-03-01T21:00:00Z',
      },
    ],
  });
  await openAt(page, db, '/meals');
  const bell = page.getByRole('button', { name: 'Notifications, 1 new' }).locator('visible=true');
  // The bell sits top right on every size of screen, never in the side bar (Felipe, 5 Dec).
  await expect(
    page.getByRole('complementary', { name: 'Side bar' }).getByRole('button', { name: /^Notifications/ }),
  ).toHaveCount(0);
  const at = (await bell.boundingBox())!;
  const view = page.viewportSize()!;
  expect(at.y).toBeLessThan(70);
  // In the corner on a computer; beside her avatar, the last thing in the bar, on a phone.
  expect(view.width - (at.x + at.width)).toBeLessThanOrEqual(view.width >= 920 ? 40 : 80);
  await bell.click();
  if (view.width >= 920) {
    // On a computer a panel drops from the bell (Felipe, 6 Dec); See all opens the page.
    const panel = page.getByRole('dialog', { name: 'Latest notifications' });
    await expect(panel).toContainText('Someone needs cover');
    await expect(panel).toContainText('Roster published');
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await bell.click();
    await panel.getByRole('button', { name: 'See all' }).click();
    await expect(page).toHaveURL(/\/notifications$/);
  }
  await expect(page.getByRole('heading', { name: 'One thing to look at.' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Earlier' })).toContainText('Roster published');
  await page.getByRole('button', { name: /Someone needs cover/ }).click();
  await expect(page).toHaveURL(/\/today$/);
  expect(db.calls.find((c) => c.method === 'PATCH' && c.path === 'notifications')).toBeTruthy();
});

test('on a computer, a notification opened from the bell panel is marked read and goes where it points', async ({
  page,
}) => {
  test.skip(page.viewportSize()!.width < 920, 'the panel is for computers');
  const db = dutyDb({
    notifications: [
      {
        id: 'n1',
        kind: 'cover_requested',
        title: 'Someone needs cover',
        body: 'Reception, Thursday 4 March.',
        link_path: '/today',
        created_at: '2027-03-02T20:00:00Z',
        read_at: null,
      },
    ],
  });
  await openAt(page, db, '/meals');
  await page.getByRole('button', { name: 'Notifications, 1 new' }).locator('visible=true').click();
  await page
    .getByRole('dialog', { name: 'Latest notifications' })
    .getByRole('button', { name: /Someone needs cover/ })
    .click();
  await expect(page).toHaveURL(/\/today$/);
  await expect(page.getByRole('dialog', { name: 'Latest notifications' })).toHaveCount(0);
  expect(db.calls.find((c) => c.method === 'PATCH' && c.path === 'notifications')).toBeTruthy();
});

test('the crest and name go home, to her first tab', async ({ page }) => {
  await openAt(page, dutyDb(), '/meals');
  await page.getByRole('button', { name: 'Creston Hub, home' }).locator('visible=true').click();
  await expect(page).toHaveURL(/\/today$/);
});

// A 2 by 2 red PNG, invented.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAE0lEQVR4nGP4z8DwnwGM/zMwAAAf7gP9NRsAMwAAAABJRU5ErkJggg==',
  'base64',
);

test('Help: a broken report can carry a photo, sent as a plain JPEG from her own folder', async ({
  page,
}) => {
  const db = dutyDb({ requests: [] });
  const uploads: { url: string; body: Buffer }[] = [];
  await page.route('https://test-project.supabase.test/storage/v1/object/request-photos/**', (route) => {
    uploads.push({ url: route.request().url(), body: route.request().postDataBuffer() ?? Buffer.alloc(0) });
    return route.fulfill({ status: 200, json: { Key: 'request-photos/x' } });
  });
  await openAt(page, db, '/help');
  await page.getByRole('button', { name: /Something is broken/ }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: 'Where' }).click();
  await page.getByRole('option', { name: 'Laundry' }).click();
  await sheet.getByLabel('What is wrong').fill('The dryer stopped');
  await sheet
    .getByLabel('Add a photo')
    .setInputFiles({ name: 'dryer.png', mimeType: 'image/png', buffer: PNG });
  await expect(sheet.getByRole('img', { name: 'Your photo' })).toBeVisible();
  await sheet.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText('Sent to housekeeping.', { exact: false })).toBeVisible();

  expect(uploads).toHaveLength(1);
  expect(uploads[0]!.url).toMatch(new RegExp(`/request-photos/${RESIDENT.id}/[0-9a-f-]{36}\\.jpg$`));
  // The file sent is a JPEG (it starts FF D8 FF), redrawn from her PNG. WebKit does not let the
  // test read an uploaded file's bytes, so this part is checked in Chromium.
  if (test.info().project.name !== 'phone-webkit') {
    expect(uploads[0]!.body.includes(Buffer.from([0xff, 0xd8, 0xff]))).toBe(true);
    expect(uploads[0]!.body.includes(Buffer.from('image/jpeg'))).toBe(true);
  }
  const sent = db.calls.find((c) => c.method === 'POST' && c.path === 'requests')?.body as Record<
    string,
    unknown
  >;
  expect(sent).toMatchObject({
    kind: 'broken',
    route_to: 'housekeeping',
    subject: 'Laundry: The dryer stopped',
  });
  expect(uploads[0]!.url.endsWith(sent.photo_path as string)).toBe(true);
});

test('housekeeping sees the photo through a short lived private link', async ({ page }) => {
  const path = `${RESIDENT.id}/11111111-1111-4111-8111-111111111111.jpg`;
  const broken = request({
    id: 'r-p',
    kind: 'broken',
    route_to: 'housekeeping',
    subject: 'Laundry: dryer',
    photo_path: path,
  });
  await page.route('https://test-project.supabase.test/storage/v1/object/sign/request-photos/**', (route) =>
    route.fulfill({ status: 200, json: { signedURL: '/object/sign/request-photos/x?token=t' } }),
  );
  await openAs(page, dutyDb({ requests: [broken] }), KEEPER, '/requests');
  await page.getByRole('button', { name: /Laundry: dryer/ }).click();
  await expect(
    page.getByRole('dialog').getByRole('img', { name: 'Photo sent with the report' }),
  ).toHaveAttribute('src', /object\/sign\/request-photos\/x\?token=t/);
});

test('if a screen fails while drawing, she sees a plain message instead of a blank app', async ({ page }) => {
  // A request of a kind this version does not know makes the window fail to draw.
  const odd = request({ id: 'r-odd', kind: 'not-a-kind', subject: 'Odd' });
  await openAs(page, dutyDb({ requests: [odd] }), OFFICE, '/requests');
  await page.getByRole('button', { name: /Odd/ }).click();
  await expect(page.getByRole('alert')).toContainText('Something went wrong.');
  await page
    .getByRole('navigation', { name: /Main|Tabs/ })
    .locator('visible=true')
    .getByRole('button', { name: 'Schedule' })
    .click();
  await expect(page.getByRole('table', { name: 'Roster' })).toBeVisible();
});
