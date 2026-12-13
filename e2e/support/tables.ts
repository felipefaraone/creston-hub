import { test, type Page } from '@playwright/test';

/* Tables show as rows on a phone (13 Dec): these find a record either way. */

/** True on the phone projects, where tables and the roster grid give way to rows. */
export const onPhone = () => test.info().project.name.startsWith('phone');

/** One record of a labelled table: its table row on a computer, its row on a phone. */
export const recordOf = (page: Page, label: string, name: RegExp) =>
  onPhone()
    ? page.locator(`[data-table-phone="${label}"] [data-row]`).filter({ hasText: name })
    : page.getByRole('table', { name: label }).getByRole('row', { name });

/** A roster cell: the grid's button on a computer; on a phone, pick the day, then the duty. */
export async function rosterCell(page: Page, duty: string, day: string) {
  if (onPhone()) {
    await page.getByRole('group', { name: 'Day' }).getByRole('button', { name: day }).click();
    return page
      .locator('[data-roster-day] [data-row]')
      .filter({ has: page.getByText(duty, { exact: true }) });
  }
  return page.getByRole('table', { name: 'Roster' }).getByRole('button', { name: `${duty}, ${day}` });
}
