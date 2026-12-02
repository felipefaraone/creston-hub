import { defineConfig, devices } from '@playwright/test';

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
  use: { baseURL, trace: 'retain-on-failure' },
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
