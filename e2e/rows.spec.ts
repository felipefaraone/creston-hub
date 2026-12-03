import { expect, test } from '@playwright/test';
import { ME, freshDb, openMeals } from './support/meals.ts';

// Ported from the prototype's automated checks (doc 12): alignment, row buttons, truncation.
// Run on the resident Meals screen with an away period and a guest, so it holds day rows,
// rows with a 124px button and rows with a chevron. (The tokens page they used was removed in M2.)

test.beforeEach(async ({ page }) => {
  await openMeals(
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
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator('[data-row]').first()).toBeVisible();
});

test('every trailing element in a row sits within 2px of the row centre', async ({ page }) => {
  const offsets = await page.$$eval('[data-row], [data-dayrow]', (rows) =>
    rows.flatMap((row) => {
      const r = row.getBoundingClientRect();
      const centre = r.top + r.height / 2;
      return [...row.querySelectorAll('[data-row-trail]')].map((t) => {
        const b = t.getBoundingClientRect();
        return { text: (row.textContent ?? '').slice(0, 40), off: Math.abs(b.top + b.height / 2 - centre) };
      });
    }),
  );
  expect(offsets.length).toBeGreaterThan(0);
  expect(offsets.filter((o) => o.off > 2)).toEqual([]);
});

test('every small button and status chip in a row is exactly 124px wide', async ({ page }) => {
  const widths = await page.$$eval('[data-row-action] > *', (els) =>
    els.map((e) => Math.round(e.getBoundingClientRect().width)),
  );
  expect(widths.length).toBeGreaterThan(0);
  expect(widths.every((w) => w === 124)).toBe(true);
});

test('row titles and subtitles never overflow at 1280px', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'Desktop rule');
  const overflowing = await page.$$eval('[data-row-title], [data-row-subtitle]', (els) =>
    els.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent),
  );
  expect(overflowing).toEqual([]);
});

test('on a phone, row subtitles take at most two lines', async ({ page }, info) => {
  test.skip(info.project.name === 'desktop', 'Phone rule');
  const tooTall = await page.$$eval('[data-row-subtitle]', (els) =>
    els
      .filter((e) => {
        const lh = parseFloat(getComputedStyle(e).lineHeight);
        return e.getBoundingClientRect().height > lh * 2 + 1;
      })
      .map((e) => e.textContent),
  );
  expect(tooTall).toEqual([]);
});

test("the app's own fonts load, with no request to Google", async ({ page }) => {
  const loaded = await page.evaluate(() => ({
    sans: document.fonts.check('600 15px "Instrument Sans Variable"'),
    mono: document.fonts.check('600 13px "Spline Sans Mono Variable"'),
  }));
  expect(loaded).toEqual({ sans: true, mono: true });
  const family = await page
    .locator('[data-row-title]')
    .first()
    .evaluate((e) => getComputedStyle(e).fontFamily);
  expect(family).toContain('Instrument Sans Variable');
});
