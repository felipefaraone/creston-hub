/* Registers the service worker (src/sw/sw.ts) and applies new versions gently.

   When a new version is deployed, the service worker takes it in the background. The page she
   is looking at is never reloaded under her fingers (she may be typing her sign in code). The
   next time she comes back to the app, it reloads once and she is on the new version.

   iPhones rarely check for updates on their own while the app sits in the background, so the
   app asks for one every time it comes back to the front. */

export function registerServiceWorker(): void {
  if (import.meta.env.DEV || !('serviceWorker' in navigator)) return;

  const sw = navigator.serviceWorker;
  // A first install also changes the controller; only a change on top of an existing one is an update.
  let hadController = sw.controller !== null;
  let updateWaiting = false;

  sw.addEventListener('controllerchange', () => {
    if (hadController) updateWaiting = true;
    hadController = true;
  });

  sw.register('/sw.js', { scope: '/' })
    .then((registration) => {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible') return;
        if (updateWaiting) {
          window.location.reload();
          return;
        }
        registration.update().catch(() => {
          /* Offline: try again next time. */
        });
      });
    })
    .catch(() => {
      /* No service worker (private mode, old browser): the app still works online. */
    });
}
