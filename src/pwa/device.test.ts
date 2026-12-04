import { describe, expect, it } from 'vitest';
import { appleNeedsHomeScreen, installOffer, iphoneSharePlace, isStandalone, phoneKind } from './device.ts';
import { manifest, THEME_GREEN } from './manifest.ts';
import { readFileSync } from 'node:fs';

const UA = {
  iphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
  iphoneChrome:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/138.0 Mobile/15E148 Safari/604.1',
  androidPhone:
    'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0 Mobile Safari/537.36',
  androidTablet:
    'Mozilla/5.0 (Linux; Android 15; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0 Safari/537.36',
  ipad: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15',
  laptop:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0 Safari/537.36',
};

describe('which phone is this', () => {
  it('an iPhone is an iPhone, in Safari or in Chrome', () => {
    expect(phoneKind(UA.iphone)).toBe('iphone');
    expect(phoneKind(UA.iphoneChrome)).toBe('iphone');
  });
  it('an Android phone is an Android phone', () => {
    expect(phoneKind(UA.androidPhone)).toBe('android');
  });
  it('laptops and tablets are not phones, so they never see the card (I2)', () => {
    expect(phoneKind(UA.laptop)).toBeNull();
    expect(phoneKind(UA.androidTablet)).toBeNull();
    expect(phoneKind(UA.ipad)).toBeNull();
  });
});

describe('opened from the home screen or not', () => {
  const win = (standaloneMedia: boolean, iosStandalone?: boolean) =>
    ({
      matchMedia: () => ({ matches: standaloneMedia }),
      navigator: { standalone: iosStandalone },
    }) as unknown as Window;

  it('the display mode says standalone', () => expect(isStandalone(win(true))).toBe(true));
  it('an older iPhone says so through navigator.standalone', () =>
    expect(isStandalone(win(false, true))).toBe(true));
  it('a browser tab is not standalone', () => expect(isStandalone(win(false, false))).toBe(false));
});

describe('what the install card offers', () => {
  const base = { standalone: false, canPrompt: false, justInstalled: false };
  it('nothing once the app is open from the home screen', () => {
    expect(installOffer({ ...base, phone: 'iphone', standalone: true })).toEqual({ kind: 'none' });
    expect(installOffer({ ...base, phone: 'android', standalone: true })).toEqual({ kind: 'none' });
  });
  it('nothing on a laptop', () => expect(installOffer({ ...base, phone: null })).toEqual({ kind: 'none' }));
  it('the iPhone steps in iPhone Safari', () =>
    expect(installOffer({ ...base, phone: 'iphone' })).toEqual({ kind: 'iphone' }));
  it('an Install button on Android when the browser offers one, steps otherwise', () => {
    expect(installOffer({ ...base, phone: 'android', canPrompt: true })).toEqual({
      kind: 'android',
      canPrompt: true,
    });
    expect(installOffer({ ...base, phone: 'android' })).toEqual({ kind: 'android', canPrompt: false });
  });
  it('a thank you once installed from the browser', () =>
    expect(installOffer({ ...base, phone: 'android', justInstalled: true })).toEqual({ kind: 'installed' }));
});

describe('the manifest', () => {
  it('opens full screen, upright, in college green, from the start page', () => {
    expect(manifest).toMatchObject({
      name: 'Creston Hub',
      short_name: 'Creston Hub',
      display: 'standalone',
      orientation: 'portrait',
      start_url: '/',
      scope: '/',
      theme_color: '#14472B',
    });
  });
  it('the theme colour is the green design token', () => {
    const tokens = readFileSync('src/styles/tokens.css', 'utf8');
    expect(tokens.toLowerCase()).toContain(`--color-green: ${THEME_GREEN.toLowerCase()};`);
  });
  it('has the 192 and 512 icons Android needs, and a maskable one', () => {
    const sizes = manifest.icons.map((i) => `${i.sizes} ${i.purpose}`);
    expect(sizes).toEqual(expect.arrayContaining(['192x192 any', '512x512 any', '288x288 maskable']));
  });
  it('every icon file exists at the size it claims', () => {
    for (const icon of manifest.icons) {
      const png = readFileSync(`public${icon.src}`);
      const [w, h] = [png.readUInt32BE(16), png.readUInt32BE(20)];
      expect(`${w}x${h}`).toBe(icon.sizes);
    }
  });
});

describe('where the Share button is on an iPhone', () => {
  it('Safari: at the bottom or in the three dots menu; Chrome: at the top right', () => {
    expect(iphoneSharePlace(UA.iphone)).toBe('at the bottom of Safari or in the three dots menu');
    expect(iphoneSharePlace(UA.iphoneChrome)).toBe('at the top right of Chrome, next to the address');
  });

  it('Apple devices need the home screen for notifications, iPads in desktop mode included', () => {
    expect(appleNeedsHomeScreen('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 5)).toBe(true);
    expect(appleNeedsHomeScreen('Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)', 5)).toBe(true);
    expect(appleNeedsHomeScreen('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15', 5)).toBe(
      true,
    );
    expect(appleNeedsHomeScreen('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15', 0)).toBe(
      false,
    );
    expect(appleNeedsHomeScreen('Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile', 5)).toBe(false);
  });
});
