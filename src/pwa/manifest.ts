/* The web app manifest: what the phone uses when Creston Hub is added to the home screen.
   Kept in its own file so a unit test can read it without building the app.

   Icons (decision I3, 3 Dec 2026): the crest from the prototype at its own size (157 x 160) on a
   white square. Never enlarged, so it stays sharp; on the 512 icon it therefore looks small.
   Replace the files in public/icons when Creston sends the crest in high quality. */

export const THEME_GREEN = '#14472B'; // --color-green, the prototype's theme-color
export const BACKGROUND = '#F5F5F2'; // --color-wash, the page background

export const manifest = {
  id: '/',
  name: 'Creston Hub',
  short_name: 'Creston Hub',
  description: 'Meals, duties and house life at Creston College.',
  lang: 'en-AU',
  start_url: '/',
  scope: '/',
  display: 'standalone' as const,
  orientation: 'portrait' as const,
  theme_color: THEME_GREEN,
  background_color: BACKGROUND,
  icons: [
    { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    // The crest sits well inside the circle Android may cut the icon to.
    { src: '/icons/icon-maskable-288.png', sizes: '288x288', type: 'image/png', purpose: 'maskable' },
  ],
};
