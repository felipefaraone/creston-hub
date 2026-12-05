import { expect, test } from '@playwright/test';
import { ME, openAt } from './support/meals.ts';
import { CLEO_COVER, dutyDb, request } from './support/duties.ts';
import { RESIDENT } from './support/supabase.ts';

// Resident duties on Today (M3). Fixed clock: 8:30am on Wednesday 3 March 2027. Ana is on
// reception 10am to 11am today and on a kitchen shift on Friday; Bea has the night phone tonight;
// Cleo needs cover for Thursday.

test('her duty today leads the headline and her day; the night phone and later duties follow', async ({
  page,
}) => {
  await openAt(page, dutyDb(), '/today');
  await expect(page.getByRole('heading', { name: 'Reception at 10am.' })).toBeVisible();
  const day = page.getByRole('region', { name: 'Your day' });
  await expect(day.locator('[data-row-title]').first()).toHaveText('Reception');
  await expect(day.getByText('10am to 11am')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Tonight' })).toContainText('Bea Test is on the night phone');
  const later = page.getByRole('region', { name: 'Later this week' });
  await expect(later).toContainText('Kitchen shift');
  await expect(later).toContainText('Fri 5 Mar');
  await expect(page.getByRole('region', { name: 'Your chore' })).toContainText('Tidy the common room');
});

test('another resident needing cover shows as a banner, and she can offer to take it', async ({ page }) => {
  const db = dutyDb();
  await openAt(page, db, '/today');
  const banner = page.getByRole('region', { name: 'Cleo needs cover' });
  await expect(banner).toContainText('Reception, Thursday 4 March, 2pm to 3pm');
  await banner.getByRole('button', { name: 'I can take it' }).click();
  await expect(banner).toContainText('The office confirms before the roster changes.');
  await banner.getByRole('button', { name: 'Yes, offer to take it' }).click();
  await expect(page.getByText('Offered. The office confirms it.')).toBeVisible();
  expect(db.calls.find((c) => c.path === 'rpc/offer_cover')?.body).toEqual({ request: CLEO_COVER.id });
  await expect(page.getByRole('region', { name: 'Cleo needs cover' })).toHaveCount(0);
});

test('she asks for cover on her own duty; the reason goes only in the conversation', async ({ page }) => {
  const db = dutyDb();
  await openAt(page, db, '/today');
  await page
    .getByRole('region', { name: 'Your day' })
    .getByRole('button', { name: /Reception/ })
    .click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: "I can't do this" }).click();
  await expect(sheet.getByText('Only the office sees why.', { exact: false })).toBeVisible();
  await sheet.getByLabel('Why, briefly (optional)').fill('Exam that morning');
  await sheet.getByRole('button', { name: 'Ask for cover' }).click();
  await expect(page.getByText('Asked. The house has been told.')).toBeVisible();

  const asked = db.calls.find((c) => c.method === 'POST' && c.path === 'requests')?.body as Record<
    string,
    unknown
  >;
  expect(asked).toMatchObject({ kind: 'cover', assignment_id: 'd-ana-rec', created_by: RESIDENT.id });
  expect(asked.body).toBeUndefined();
  const said = db.calls.find((c) => c.method === 'POST' && c.path === 'request_messages')?.body;
  expect(said).toMatchObject({ body: 'Exam that morning', author: RESIDENT.id });
  await expect(page.getByRole('region', { name: 'Your day' })).toContainText(
    'You asked for cover. Still yours until someone offers.',
  );
});

test('while nobody has offered she can withdraw; once someone offers she sees who', async ({ page }) => {
  const mine = request({
    id: 'r-mine',
    kind: 'cover',
    assignment_id: 'd-ana-rec',
    subject: 'Cover for Reception',
  });
  const db = dutyDb({
    requests: [
      mine,
      request({
        id: 'r-kitchen',
        kind: 'cover',
        status: 'offered',
        assignment_id: 'd-ana-kitchen',
        covered_by_person_id: 'p-bea',
        route_to: 'housekeeping',
      }),
    ],
  });
  await openAt(page, db, '/today');
  await expect(page.getByRole('region', { name: 'Later this week' })).toContainText(
    'Bea offered. Still yours until it is confirmed.',
  );
  await page
    .getByRole('region', { name: 'Later this week' })
    .getByRole('button', { name: /Kitchen shift/ })
    .click();
  await expect(page.getByRole('dialog')).toContainText('Bea Test offered. Housekeeping is confirming it.');
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Never mind, I can do it' })).toHaveCount(
    0,
  );
  await page.keyboard.press('Escape');

  await page
    .getByRole('region', { name: 'Your day' })
    .getByRole('button', { name: /Reception/ })
    .click();
  await page.getByRole('dialog').getByRole('button', { name: 'Never mind, I can do it' }).click();
  await expect(page.getByText('Withdrawn. It is still yours.')).toBeVisible();
  expect(db.calls.find((c) => c.method === 'PATCH' && c.path === 'requests')?.body).toEqual({
    status: 'withdrawn',
  });
});

test('the night phone shows a Call button only once the office has set the number', async ({ page }) => {
  const db = dutyDb();
  db.tables.settings = [...db.tables.settings!, { key: 'night_phone.number', value: '0400 000 000' }];
  await openAt(page, db, '/today');
  await expect(
    page.getByRole('region', { name: 'Tonight' }).getByRole('link', { name: 'Call' }),
  ).toHaveAttribute('href', 'tel:0400000000');
});

test('with no number set there is no Call button', async ({ page }) => {
  await openAt(page, dutyDb(), '/today');
  await expect(page.getByRole('region', { name: 'Tonight' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Tonight' }).getByRole('link', { name: 'Call' })).toHaveCount(
    0,
  );
});

// Review, 5 Dec: a cake has no clock time. It says whose it is, and one she took herself she
// gives up herself instead of asking the house for cover.
test('a cake she took herself says whose it is, and she gives it up without asking for cover', async ({
  page,
}) => {
  const db = dutyDb();
  db.tables.duty_types = [
    ...db.tables.duty_types!,
    { id: 't-cake', key: 'cake', name: 'Birthday cake', confirmed_by: 'admin', sort: 4 },
  ];
  db.tables.assignments = [
    ...db.tables.assignments!,
    {
      id: 'd-cake',
      duty_type_id: 't-cake',
      person_id: ME,
      about_person_id: 'p-bea',
      created_by: RESIDENT.id,
      on_date: '2027-03-05',
      starts_at: null,
      ends_at: null,
      published_at: '2027-03-01T00:00:00Z',
    },
  ];
  db.rpc.give_up_cake = () => {
    db.tables.assignments = db.tables.assignments!.filter((a) => a.id !== 'd-cake');
    return null;
  };
  await openAt(page, db, '/today');
  const later = page.getByRole('region', { name: 'Later this week' });
  await expect(later).toContainText('Birthday cake');
  await expect(later).toContainText('for Bea');
  await later.getByRole('button', { name: /Birthday cake/ }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByRole('button', { name: "I can't do this" })).toHaveCount(0);
  await sheet.getByRole('button', { name: 'Give it up' }).click();
  await expect(page.getByText('Given up. Someone else can take it.')).toBeVisible();
  expect(db.calls.find((c) => c.path === 'rpc/give_up_cake')?.body).toEqual({ assignment: 'd-cake' });
});
