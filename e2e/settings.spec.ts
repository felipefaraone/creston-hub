import { expect, test, type Page } from '@playwright/test';
import { openAt, ME, NOW } from './support/meals.ts';
import { servePostgrest } from './support/postgrest.ts';
import { houseDb } from './support/house.ts';
import { RESIDENT, signedIn } from './support/supabase.ts';

// Settings: her details, notifications, what the college sets, what we hold (prototype `Profile`).
// Fixed clock as elsewhere.

function profileDb() {
  const db = houseDb({
    person_details: [{ person_id: ME, email: 'ana@example.test', mobile: null, room: '7' }],
    person_diets: [{ person_id: ME, diet: 'halal' }],
    notification_prefs: [{ account_id: RESIDENT.id, kind: 'notice', enabled: false }],
  });
  return db;
}

/** Opens one section of Settings: a tap in the list on any size of screen. */
async function openSection(page: Page, name: RegExp) {
  await page.getByRole('navigation', { name: 'Settings' }).getByRole('button', { name }).click();
}

test('the account menu opens Settings; name and email are read only', async ({ page }) => {
  await openAt(page, profileDb(), '/today');
  await page.getByRole('button', { name: 'Account' }).locator('visible=true').click();
  await page.getByRole('menuitem', { name: 'Settings' }).click();
  await expect(page).toHaveURL(/\/settings$/);
  await openSection(page, /^Your details/);
  await expect(page.getByLabel('Email')).toHaveValue('ana@example.test');
  await expect(page.getByLabel('Email')).not.toBeEditable();
  await expect(page.getByLabel('Full name')).not.toBeEditable();
  // Her room is not on the first screen: it sits under "Set by the college", a deliberate tap.
  await expect(page.getByText('Room 7')).toHaveCount(0);
});

test('an old link to /profile lands on Settings', async ({ page }) => {
  await openAt(page, profileDb(), '/profile');
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.getByRole('navigation', { name: 'Settings' })).toBeVisible();
});

test('Set by the college shows her room, dietary code and resident tutor, nothing to change', async ({
  page,
}) => {
  await openAt(page, profileDb(), '/settings');
  await openSection(page, /^Set by the college/);
  const section = page.getByRole('region', { name: 'Set by the college' });
  await expect(section).toContainText('Room 7, North Wing');
  await expect(section).toContainText('Halal');
  await expect(section).toContainText('Tess Tutor');
  await expect(section.getByRole('textbox')).toHaveCount(0);
});

test('What we hold about you links out to the UNSW portal and stores nothing', async ({ page }) => {
  const db = profileDb();
  await openAt(page, db, '/settings');
  await openSection(page, /^What we hold about you/);
  const link = page.getByRole('link', { name: 'Open the UNSW portal' });
  await expect(link).toHaveAttribute('href', 'https://unsw.caseiq.app/portal');
  await expect(link).toHaveAttribute('target', '_blank');
  expect(db.calls.filter((c) => c.method !== 'GET')).toHaveLength(0);
});

test('she saves what people call her, her mobile and her birthday from dropdowns', async ({ page }) => {
  const db = profileDb();
  await openAt(page, db, '/settings');
  await openSection(page, /^Your details/);
  const save = page.getByRole('button', { name: 'Save changes' });
  await expect(save).toBeDisabled();
  await page.getByLabel('What people call you').fill('Annie');
  await page.getByLabel('Mobile').fill('0412345678');
  await expect(page.getByLabel('Mobile')).toHaveValue('0412 345 678');
  await page.getByRole('button', { name: /^Birthday day/ }).click();
  await page
    .getByRole('listbox', { name: 'Birthday day' })
    .getByRole('option', { name: '9', exact: true })
    .click();
  await page.getByRole('button', { name: /^Birthday month/ }).click();
  await page.getByRole('listbox', { name: 'Birthday month' }).getByRole('option', { name: 'June' }).click();
  await save.click();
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

test('a day without a month, or a wrong mobile, is said next to the field and nothing is saved', async ({
  page,
}) => {
  const db = profileDb();
  await openAt(page, db, '/settings');
  await openSection(page, /^Your details/);
  await page.getByLabel('Mobile').fill('0412');
  await page.getByRole('button', { name: /^Birthday day/ }).click();
  await page.getByRole('option', { name: '9', exact: true }).click();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('An Australian mobile, ten digits starting with 04.')).toBeVisible();
  await expect(page.getByText('Pick a day and a month.')).toBeVisible();
  expect(db.calls.some((c) => c.method === 'PATCH')).toBe(false);
});

test('Escape closes an open dropdown, and the list never leaves the screen', async ({ page }) => {
  await openAt(page, profileDb(), '/settings');
  await openSection(page, /^Your details/);
  await page.getByRole('button', { name: /^Birthday month/ }).click();
  const list = page.getByRole('listbox', { name: 'Birthday month' });
  await expect(list).toBeVisible();
  const box = (await list.boundingBox())!;
  const view = page.viewportSize()!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(view.width);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(view.height);
  await page.keyboard.press('Escape');
  await expect(list).toHaveCount(0);
});

test('every notification is a switch; the always on ones are switched on and cannot be changed', async ({
  page,
}) => {
  const db = profileDb();
  await openAt(page, db, '/settings');
  await openSection(page, /^Notifications/);
  const choice = page.getByRole('group', { name: 'Your choice' });
  await expect(choice.getByRole('switch', { name: /Every notice/ })).toHaveAttribute('aria-checked', 'false');
  const cover = choice.getByRole('switch', { name: /Someone else needs cover/ });
  await expect(cover).toHaveAttribute('aria-checked', 'true');
  await cover.click();
  // It moves at once, before the save comes back.
  await expect(cover).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByText('Switched off.')).toBeVisible();
  expect(db.calls.find((c) => c.method === 'POST' && c.path === 'notification_prefs')?.body).toEqual({
    account_id: RESIDENT.id,
    kind: 'cover_requested',
    enabled: false,
  });
  // Tapping the words flips it too.
  await choice.getByText('Every notice, not just the important ones').click();
  await expect(choice.getByRole('switch', { name: /Every notice/ })).toHaveAttribute('aria-checked', 'true');
  const always = page.getByRole('group', { name: 'Always on' }).getByRole('switch');
  await expect(always).toHaveCount(7);
  for (const s of await always.all()) {
    await expect(s).toHaveAttribute('aria-checked', 'true');
    await expect(s).toBeDisabled();
  }
});

test('a switch that fails to save goes back', async ({ page }) => {
  const db = profileDb();
  db.refuse = (table) => (table === 'notification_prefs' ? 'Not allowed' : null);
  await openAt(page, db, '/settings');
  await openSection(page, /^Notifications/);
  const cover = page
    .getByRole('group', { name: 'Your choice' })
    .getByRole('switch', { name: /Someone else needs cover/ });
  await cover.click();
  await expect(cover).toHaveAttribute('aria-checked', 'true');
});

test('changing section does not refetch this phone, so nothing jumps', async ({ page }) => {
  const db = profileDb();
  await openAt(page, db, '/settings');
  await openSection(page, /^Notifications/);
  const card = page.getByRole('group', { name: 'This phone' });
  await expect(card).not.toContainText('Checking this phone.');
  const words = await card.innerText();
  const asked = db.calls.filter((c) => c.path === 'settings').length;
  if (page.viewportSize()!.width < 920) await page.getByRole('button', { name: 'All settings' }).click();
  await openSection(page, /^What we hold about you/);
  if (page.viewportSize()!.width < 920) await page.getByRole('button', { name: 'All settings' }).click();
  await openSection(page, /^Notifications/);
  // The card is there straight away with the same words, not drawn in later.
  expect(await card.innerText()).toBe(words);
  expect(db.calls.filter((c) => c.path === 'settings').length).toBe(asked);
});

// Push on this phone (M5). The real subscription needs a push service, so these check what she is
// told in each state; the delivery path is covered by the database tests and the setup run.
test('before push is set up she is told everything waits under the bell', async ({ page }, info) => {
  test.skip(info.project.name === 'phone-webkit', 'iPhone in a browser tab sees the install step instead');
  await openAt(page, profileDb(), '/settings');
  await openSection(page, /^Notifications/);
  await expect(page.getByRole('group', { name: 'This phone' })).toContainText(
    'Notifications to phones are not switched on yet.',
  );
  await expect(page.getByRole('switch', { name: 'Notifications on this phone' })).toHaveCount(0);
});

test('once push is set up she can turn it on for this phone', async ({ page }, info) => {
  test.skip(info.project.name === 'phone-webkit', 'iPhone in a browser tab sees the install step instead');
  const db = profileDb();
  db.tables.settings = [...db.tables.settings!, { key: 'push.vapid_public_key', value: 'B'.padEnd(87, 'A') }];
  // Headless browsers report notifications as denied whatever is granted; a phone has not asked her yet.
  await page.addInitScript(() => Object.defineProperty(Notification, 'permission', { get: () => 'default' }));
  await openAt(page, db, '/settings');
  await openSection(page, /^Notifications/);
  await expect(page.getByRole('group', { name: 'This phone' })).toContainText(
    'This phone does not get your notifications yet.',
  );
  const sw = page.getByRole('switch', { name: 'Notifications on this phone' });
  await expect(sw).toBeVisible();
  await expect(sw).toHaveAttribute('aria-checked', 'false');
});

test('on iPhone in a browser tab she is sent to add the app first', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone-webkit', 'iPhone only');
  // Opened in Safari, not from the home screen.
  await page.clock.setFixedTime(NOW);
  await signedIn(page);
  await servePostgrest(page, profileDb());
  await page.goto('/settings');
  await openSection(page, /^Notifications/);
  await expect(page.getByRole('group', { name: 'This phone' })).toContainText(
    'add Creston Hub to your home screen',
  );
});

// Her photo (M5): crop on the phone, the office approves, she can take it down.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAE0lEQVR4nGP4z8DwnwGM/zMwAAAf7gP9NRsAMwAAAABJRU5ErkJggg==',
  'base64',
);

test('she crops a photo and sends it to the office; the house sees nothing until it is approved', async ({
  page,
}) => {
  const db = profileDb();
  db.tables.photo_queue = [];
  db.rpc.submit_my_photo = (args) => {
    db.tables.photo_queue!.push({
      person_id: ME,
      storage_path: String(args.path),
      status: 'pending',
      submitted_at: '2027-03-03T08:30:00Z',
      reviewed_at: null,
    });
    return 'q-1';
  };
  const uploads: string[] = [];
  await page.route('https://test-project.supabase.test/storage/v1/object/profile-photos/**', (route) => {
    uploads.push(route.request().url());
    return route.fulfill({ status: 200, json: { Key: 'profile-photos/x' } });
  });
  await page.route('https://test-project.supabase.test/storage/v1/object/sign/profile-photos', (route) =>
    route.fulfill({ status: 200, json: [] }),
  );
  await openAt(page, db, '/settings');
  await page.getByRole('button', { name: 'Add a photo' }).click();
  const sheet = page.getByRole('dialog', { name: 'Profile photo' });
  await expect(sheet).toContainText('The office looks at every photo before the house sees it.');
  await sheet
    .getByLabel('Choose from your photos')
    .first()
    .setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: PNG });
  const crop = page.getByRole('dialog', { name: 'Adjust your photo' });
  const picture = crop.getByRole('img', { name: 'Your photo, as the house will see it' });
  await expect(picture).toBeVisible();
  await crop.getByLabel('Zoom', { exact: true }).fill('2');
  await crop.getByRole('button', { name: 'Zoom in' }).click();
  // The picture, the zoom and both buttons share one centred column.
  const use = crop.getByRole('button', { name: 'Use this photo' });
  const another = crop.getByRole('button', { name: 'Pick another' });
  const [pb, ub, ab] = [
    (await picture.boundingBox())!,
    (await use.boundingBox())!,
    (await another.boundingBox())!,
  ];
  expect(Math.abs(pb.x - ub.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(pb.width - ub.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(ub.x - ab.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(ub.width - ab.width)).toBeLessThanOrEqual(1);
  await use.click();
  await expect(page.getByText('Sent. The house sees it once the office has looked at it.')).toBeVisible();
  expect(uploads).toHaveLength(1);
  expect(uploads[0]).toMatch(new RegExp(`/profile-photos/${ME}/[0-9a-f-]{36}\\.jpg$`));
  const asked = db.calls.find((c) => c.path === 'rpc/submit_my_photo')?.body as { path: string };
  expect(uploads[0]!.endsWith(asked.path)).toBe(true);
  await expect(page.getByText('Your photo is waiting for the office.')).toBeVisible();
  await page.getByRole('button', { name: 'Change your photo' }).click();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Remove photo' })).toBeVisible();
});

test('she is told when the office did not approve her photo', async ({ page }) => {
  const db = profileDb();
  db.tables.photo_queue = [
    {
      person_id: ME,
      storage_path: `${ME}/22222222-2222-4222-8222-222222222222.jpg`,
      status: 'rejected',
      submitted_at: '2027-03-01T08:30:00Z',
      reviewed_at: '2027-03-02T08:30:00Z',
    },
  ];
  await openAt(page, db, '/settings');
  await expect(page.getByRole('alert')).toContainText('That photo was not approved.');
});

test('she takes her photo down herself, without asking anyone', async ({ page }) => {
  const db = profileDb();
  db.tables.people = db.tables.people!.map((p) =>
    p.id === ME ? { ...p, photo_path: `${ME}/11111111-1111-4111-8111-111111111111.jpg` } : p,
  );
  db.tables.photo_queue = [];
  db.rpc.remove_my_photo = () => {
    db.tables.people = db.tables.people!.map((p) => (p.id === ME ? { ...p, photo_path: null } : p));
    return null;
  };
  await page.route('https://test-project.supabase.test/storage/v1/object/sign/profile-photos', (route) =>
    route.fulfill({ status: 200, json: [] }),
  );
  await openAt(page, db, '/settings');
  await page.getByRole('button', { name: 'Change your photo' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove photo' }).click();
  await expect(page.getByText('Photo removed.')).toBeVisible();
  expect(db.calls.some((c) => c.path === 'rpc/remove_my_photo')).toBe(true);
  await expect(page.getByRole('button', { name: 'Add a photo' })).toBeVisible();
});
