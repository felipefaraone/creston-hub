import { expect, test, type Page } from '@playwright/test';
import { NOW } from './support/meals.ts';
import { signedIn } from './support/supabase.ts';
import { openedFromHomeScreen } from './support/device.ts';
import { servePostgrest, type FakeDb } from './support/postgrest.ts';
import { houseDb, RESIDENT } from './support/house.ts';
import { KEEPER, OFFICE } from './support/duties.ts';
import { COOK } from './support/kitchen.ts';

// No copy breaks a line or is cut (Felipe, 11 Dec 2026): on every screen of every login, on a phone
// and on a computer, headlines, the sentence under them, hints, row titles and subtitles, and the
// segments of a segmented control each fit on one line. Words people type (a notice, an event's
// details, a request) are theirs and may run on; the screens mark those with data-free.

const COMMITTEE = { id: 'a-hc', kind: 'committee', person: null };

function db(): FakeDb {
  const d = houseDb({
    person_details: [{ person_id: 'p-bea', email: 'bea@example.test', mobile: null, room: '12' }],
    invitations: [],
  });
  d.rpc.house_contacts = () => [];
  return d;
}

async function open(page: Page, account: object, path: string) {
  // Phones are checked at 375px, the narrowest iPhone in use (SE and mini), so copy that fits
  // has room to spare on a larger iPhone, where Safari draws text a little wider.
  const size = page.viewportSize()!;
  if (size.width < 700) await page.setViewportSize({ width: 375, height: size.height });
  await openedFromHomeScreen(page);
  await page.clock.setFixedTime(NOW);
  await signedIn(page, account);
  await servePostgrest(page, db());
  await page.goto(path);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(250);
}

/** Everything on the page that breaks a line or is cut. */
async function broken(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const visible = (e: Element) => (e as HTMLElement).offsetParent !== null && !e.closest('[data-free]');
    for (const e of document.querySelectorAll('[data-row-title], [data-row-subtitle], [data-seg]')) {
      if (visible(e) && e.scrollWidth > e.clientWidth + 1) out.push(`cut: ${e.textContent}`);
    }
    // No table scrolls sideways: everything on it is seen without swiping (12 Dec).
    for (const t of document.querySelectorAll('table')) {
      const box = t.parentElement!;
      if (visible(t) && box.scrollWidth > box.clientWidth + 1)
        out.push(`scrolls sideways: ${t.getAttribute('aria-label') ?? t.rows[0]?.textContent}`);
    }
    for (const e of document.querySelectorAll('[data-title], [data-lede], [data-hint]')) {
      if (!visible(e)) continue;
      const lh = parseFloat(getComputedStyle(e).lineHeight) || 20;
      if (e.getBoundingClientRect().height > lh * 1.5) out.push(`wraps: ${e.textContent}`);
    }
    return out;
  });
}

/** Opens a screen, then each part of its segmented control in turn. */
async function sweep(page: Page, account: object, path: string): Promise<string[]> {
  await open(page, account, path);
  const found = [...(await broken(page))];
  const segs = page.locator('[role="group"] > [data-seg]');
  const n = await segs.count();
  for (let i = 1; i < n; i++) {
    await segs.nth(i).click();
    await page.waitForTimeout(150);
    found.push(...(await broken(page)));
  }
  return found.map((f) => `${path}: ${f}`);
}

const SCREENS: [string, object, string[]][] = [
  ['resident', RESIDENT, ['/today', '/diary', '/meals', '/house', '/help', '/settings']],
  ['office', OFFICE, ['/overview', '/requests', '/schedule', '/house', '/settings']],
  ['housekeeping', KEEPER, ['/meals', '/requests', '/house-care', '/calendar', '/residents']],
  ['cook', COOK, ['/today', '/week', '/calendar']],
  ['committee', COMMITTEE, ['/events', '/board', '/google-calendar']],
];

for (const [who, account, paths] of SCREENS) {
  test(`no copy breaks a line or is cut: ${who}`, async ({ page }) => {
    test.setTimeout(60_000);
    const found: string[] = [];
    for (const p of paths) found.push(...(await sweep(page, account, p)));
    expect([...new Set(found)]).toEqual([]);
  });
}
