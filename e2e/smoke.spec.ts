import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

test('every design token exists in the running app', async ({ page }) => {
  const css = readFileSync('src/styles/tokens.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const names = [...css.matchAll(/(--[a-z0-9-]+)\s*:\s*(?!initial)[^;]+;/gi)].map((m) => m[1]!);
  expect(names.length).toBeGreaterThan(60);
  await page.goto('/');
  const missing = await page.evaluate(
    (all) => all.filter((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim() === ''),
    names,
  );
  expect(missing).toEqual([]);
});

for (const path of ['/', '/dev/tokens']) {
  test(`${path} loads with zero runtime errors`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    await page.goto(path);
    await expect(page.locator('#root')).not.toBeEmpty();
    expect(errors).toEqual([]);
  });
}

test('opening the app makes no requests to other websites', async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const external: string[] = [];
  page.on('request', (r) => {
    const url = new URL(r.url());
    if (url.protocol.startsWith('http') && url.origin !== origin) external.push(r.url());
  });
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  expect(external).toEqual([]);
});
