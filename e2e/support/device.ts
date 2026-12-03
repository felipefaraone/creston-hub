import type { Page } from '@playwright/test';

// Phones as the install card sees them (src/pwa/device.ts). The user agent decides which phone;
// these helpers decide whether the app was opened from the home screen and what Android offers.

export const UA = {
  iphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
  android:
    'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0 Mobile Safari/537.36',
  laptop:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0 Safari/537.36',
};

/** Makes the page believe it was opened from its home screen icon. */
export async function openedFromHomeScreen(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const original = window.matchMedia.bind(window);
    window.matchMedia = (query: string) =>
      query.includes('display-mode: standalone')
        ? ({
            matches: true,
            media: query,
            onchange: null,
            addEventListener: () => {},
            removeEventListener: () => {},
            addListener: () => {},
            removeListener: () => {},
            dispatchEvent: () => false,
          } as MediaQueryList)
        : original(query);
    Object.defineProperty(navigator, 'standalone', { value: true, configurable: true });
  });
}

/** Android's install offer, as Chrome fires it. Records whether the dialog was shown. */
export async function androidOffersInstall(page: Page, outcome: 'accepted' | 'dismissed'): Promise<void> {
  await page.addInitScript((choice) => {
    const w = window as Window & { installDialogShown?: boolean };
    w.installDialogShown = false;
    window.addEventListener('load', () => {
      const e = new Event('beforeinstallprompt', { cancelable: true }) as Event & {
        prompt: () => Promise<void>;
        userChoice: Promise<{ outcome: string }>;
      };
      e.prompt = async () => {
        w.installDialogShown = true;
        if (choice === 'accepted') setTimeout(() => window.dispatchEvent(new Event('appinstalled')), 0);
      };
      e.userChoice = Promise.resolve({ outcome: choice });
      window.dispatchEvent(e);
    });
  }, outcome);
}
