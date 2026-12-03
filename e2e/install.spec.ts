import { expect, test, type Page } from '@playwright/test';
import { androidOffersInstall, openedFromHomeScreen, UA } from './support/device.ts';
import { simulateSupabase } from './support/supabase.ts';

// Home screen install (M1 step 5): the manifest, the install card and the service worker.

const card = (page: Page) => page.locator('[data-install-card]');
const iphoneFirst = (page: Page) =>
  page.getByRole('heading', { name: 'Add Creston Hub to your home screen' });
const signInHeading = (page: Page) => page.getByRole('heading', { name: 'Sign in', exact: true });

async function signIn(page: Page) {
  await page.getByLabel('Your email').fill('ana@example.test');
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await page.getByLabel('Code').fill('123456');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Hello, Ana Test' })).toBeVisible();
}

test.describe('what the phone reads when the app is added to the home screen', () => {
  test('the manifest names the app, opens it full screen and upright, in college green', async ({
    request,
  }) => {
    const res = await request.get('/manifest.webmanifest');
    expect(res.ok()).toBe(true);
    const m = await res.json();
    expect(m).toMatchObject({
      name: 'Creston Hub',
      short_name: 'Creston Hub',
      start_url: '/',
      scope: '/',
      display: 'standalone',
      orientation: 'portrait',
      theme_color: '#14472B',
    });
    for (const icon of m.icons as { src: string; sizes: string }[]) {
      const png = await (await request.get(icon.src)).body();
      expect(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, icon.src).toBe(icon.sizes);
    }
  });

  test('the page links the manifest, the 180px iPhone icon and the theme colour', async ({
    page,
    request,
  }) => {
    await page.goto('/');
    await expect(page.locator('link[rel="manifest"]')).toHaveCount(1);
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#14472B');
    await expect(page.locator('meta[name="apple-mobile-web-app-title"]')).toHaveAttribute(
      'content',
      'Creston Hub',
    );
    const href = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href');
    const png = await (await request.get(href!)).body();
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([180, 180]);
  });
});

test.describe('on an iPhone in Safari', () => {
  test.use({ userAgent: UA.iphone });

  test('the install steps come before sign in (I1)', async ({ page }) => {
    await page.goto('/');
    await expect(iphoneFirst(page)).toBeVisible();
    await expect(
      page.getByRole('list', { name: 'How to add Creston Hub' }).getByRole('listitem'),
    ).toHaveCount(3);
    await expect(page.getByText('Add to Home Screen', { exact: true })).toBeVisible();
    await expect(page.getByLabel('Your email')).toHaveCount(0);
  });

  test('"sign in here instead" opens sign in, and stays chosen on reload', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Sign in here instead' }).click();
    await expect(signInHeading(page)).toBeVisible();
    await expect(card(page)).toHaveCount(0);
    await page.reload();
    await expect(signInHeading(page)).toBeVisible();
  });

  test('once signed in in Safari, the card still asks her to add the app', async ({ page }) => {
    await simulateSupabase(page, {});
    await page.goto('/');
    await page.getByRole('button', { name: 'Sign in here instead' }).click();
    await signIn(page);
    await expect(card(page)).toBeVisible();
    await expect(card(page)).toContainText('You will sign in once more in the app.');
  });
});

test.describe('on an iPhone, opened from the home screen', () => {
  test.use({ userAgent: UA.iphone });

  test('there is no install card: sign in straight away', async ({ page }) => {
    await openedFromHomeScreen(page);
    await page.goto('/');
    await expect(signInHeading(page)).toBeVisible();
    await expect(iphoneFirst(page)).toHaveCount(0);
    await expect(card(page)).toHaveCount(0);
  });
});

test.describe('on an Android phone in the browser', () => {
  test.use({ userAgent: UA.android });

  test("the card offers one Install button, which opens Android's install dialog", async ({ page }) => {
    await androidOffersInstall(page, 'accepted');
    await page.goto('/');
    await expect(signInHeading(page)).toBeVisible();
    await expect(card(page)).toContainText('Install Creston Hub');
    await page.getByRole('button', { name: 'Install', exact: true }).click();
    expect(
      await page.evaluate(() => (window as Window & { installDialogShown?: boolean }).installDialogShown),
    ).toBe(true);
    await expect(card(page)).toContainText('Open Creston Hub from its icon on your home screen.');
  });

  test('if she says no, the button goes, because Android allows one offer', async ({ page }) => {
    await androidOffersInstall(page, 'dismissed');
    await page.goto('/');
    await page.getByRole('button', { name: 'Install', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Install', exact: true })).toHaveCount(0);
    await expect(card(page)).toContainText('Install app');
  });

  test('without an offer from the browser, the card names the menu item instead', async ({ page }) => {
    await page.goto('/');
    await expect(card(page)).toContainText(
      'Open your browser menu and tap Install app or Add to Home screen.',
    );
    await expect(page.getByRole('button', { name: 'Install', exact: true })).toHaveCount(0);
  });

  test('opened from the home screen, there is no card', async ({ page }) => {
    await openedFromHomeScreen(page);
    await androidOffersInstall(page, 'accepted');
    await page.goto('/');
    await expect(signInHeading(page)).toBeVisible();
    await expect(card(page)).toHaveCount(0);
  });
});

test.describe('on a laptop', () => {
  test.use({
    userAgent: UA.laptop,
    viewport: { width: 1280, height: 800 },
    isMobile: false,
    hasTouch: false,
  });

  test('there is no install card (I2)', async ({ page }) => {
    await page.goto('/');
    await expect(signInHeading(page)).toBeVisible();
    await expect(card(page)).toHaveCount(0);
  });
});

test.describe('the service worker', () => {
  test.use({ serviceWorkers: 'allow' });

  // Service workers are tested in Chromium only; WebKit in Playwright does not run them reliably.
  test.skip(({ browserName }) => browserName !== 'chromium', 'Chromium only');

  async function waitForServiceWorker(page: Page) {
    await page.goto('/');
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) {
        await new Promise((r) =>
          navigator.serviceWorker.addEventListener('controllerchange', r, { once: true }),
        );
      }
    });
  }

  test('the app opens with no connection, at any address', async ({ page, context }) => {
    await waitForServiceWorker(page);
    await context.setOffline(true);
    await page.reload();
    await expect(signInHeading(page)).toBeVisible();
    await page.goto('/today');
    await expect(signInHeading(page)).toBeVisible();
    await context.setOffline(false);
  });

  test('nothing from Supabase is ever kept in a cache, only the app shell', async ({ page, context }) => {
    await simulateSupabase(context, {});
    await waitForServiceWorker(page);
    await signIn(page);
    // The app reads her login row once more after a reload, through the service worker's page.
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Hello, Ana Test' })).toBeVisible();

    const origin = new URL(page.url()).origin;
    const cached = await page.evaluate(async () => {
      const urls: string[] = [];
      for (const name of await caches.keys()) {
        for (const req of await (await caches.open(name)).keys()) urls.push(req.url);
      }
      return urls;
    });
    expect(cached.length).toBeGreaterThan(5);
    expect(cached.filter((u) => u.includes('supabase'))).toEqual([]);
    expect(cached.filter((u) => !u.startsWith(origin))).toEqual([]);
    // Only built files: the page, its scripts, styles, fonts, icons and the manifest.
    expect(
      cached
        .map((u) => new URL(u).pathname)
        .filter(
          (p) =>
            !/^\/(index\.html|manifest\.webmanifest|assets\/[^/]+\.(js|css|woff2)|icons\/[^/]+\.png)$/.test(
              p,
            ),
        ),
    ).toEqual([]);
  });
});
