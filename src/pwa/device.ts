/* Plain rules for the install card, kept apart from React so they can be unit tested.

   Decision I2 (3 Dec 2026): the card shows on phones only. A laptop gets notifications from the
   browser without installing anything. Decision I1: on an iPhone, installing comes before
   signing in, because a sign in made in Safari does not carry over to the home screen app. */

export type Phone = 'iphone' | 'android';

/** Which kind of phone this is, or null for anything else (laptops, desktops, tablets). */
export function phoneKind(userAgent: string): Phone | null {
  if (/iPhone|iPod/.test(userAgent)) return 'iphone';
  // Android phones say "Mobile"; Android tablets do not.
  if (/Android/.test(userAgent) && /Mobile/.test(userAgent)) return 'android';
  return null;
}

/** iPhone or iPad: Apple sends notifications only to an app added to the home screen (iOS 16.4
    and later). An iPad in desktop mode calls itself a Mac, but a Mac has no touch screen. The
    install card stays on phones only (I2); this decides what Profile says about notifications. */
export function appleNeedsHomeScreen(userAgent: string, maxTouchPoints: number): boolean {
  if (/iPhone|iPod|iPad/.test(userAgent)) return true;
  return /Macintosh/.test(userAgent) && maxTouchPoints > 1;
}

/** True when the app was opened from its home screen icon rather than in a browser tab. */
export function isStandalone(win: Pick<Window, 'matchMedia' | 'navigator'>): boolean {
  if (win.matchMedia('(display-mode: standalone)').matches) return true;
  // Older iPhones report it only here.
  return (win.navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/** What the install card should offer, if anything. */
export type InstallOffer =
  { kind: 'none' } | { kind: 'iphone' } | { kind: 'android'; canPrompt: boolean } | { kind: 'installed' };

export function installOffer(opts: {
  phone: Phone | null;
  standalone: boolean;
  canPrompt: boolean;
  justInstalled: boolean;
}): InstallOffer {
  if (opts.standalone || !opts.phone) return { kind: 'none' };
  if (opts.justInstalled) return { kind: 'installed' };
  if (opts.phone === 'iphone') return { kind: 'iphone' };
  return { kind: 'android', canPrompt: opts.canPrompt };
}

/** Where the Share button is in this iPhone browser (M1 walk, 4 Dec 2026: Chrome on iPhone has it
    at the top right, not at the bottom). */
export function iphoneSharePlace(userAgent: string): string {
  if (/CriOS/.test(userAgent)) return 'at the top right of Chrome, next to the address';
  if (/FxiOS|EdgiOS|OPiOS/.test(userAgent)) return "in your browser's menu";
  return 'at the bottom of Safari or in the three dots menu';
}
