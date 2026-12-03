import { defineConfig, devices } from '@playwright/test';

// Lets the simulated Supabase also answer requests made by the service worker (Chromium), so the
// test "nothing from Supabase is ever kept in a cache" fails for the right reason if the service
// worker ever starts handling Supabase calls. Set here so every test worker inherits it.
process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS ??= '1';

// BASE_URL points the tests at staging; without it they run against a local production build.
const baseURL = process.env.BASE_URL ?? 'http://localhost:4173';

// LOCAL_CHROME lets a machine that cannot download Playwright's browsers use an installed Chrome.
// CI runs inside Playwright's own image, which carries the browsers, and leaves this unset.
const localChrome = process.env.LOCAL_CHROME;
const chromiumLaunch = localChrome ? { launchOptions: { executablePath: localChrome } } : {};

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  // Service workers are blocked so every test sees the network as written. The tests about the
  // service worker itself (e2e/install.spec.ts) switch it back on.
  use: { baseURL, trace: 'retain-on-failure', serviceWorkers: 'block' },
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 }, ...chromiumLaunch },
    },
    {
      name: 'phone-chromium',
      use: { ...devices['Pixel 7'], ...chromiumLaunch },
    },
    ...(localChrome ? [] : [{ name: 'phone-webkit', use: { ...devices['iPhone 15'] } }]),
  ],
  webServer: process.env.BASE_URL
    ? undefined
    : { command: 'npm run preview', url: baseURL, reuseExistingServer: !process.env.CI, timeout: 60_000 },
});
