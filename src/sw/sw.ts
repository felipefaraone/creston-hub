/// <reference lib="webworker" />
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';

/* Service worker for Creston Hub (M1 step 5).

   What it does, and nothing more:
   1. Keeps the app shell (the page, its scripts, styles, fonts and icons) on the device, so the
      installed app opens even with no signal.
   2. Answers every page address (for example /today) with that cached page, offline too.

   What it never does: cache anything from Supabase, or any other answer from the network.
   Every request that is not part of the shell goes straight to the network, untouched.
   Resident data therefore never sits in a cache on the phone (doc 05 §3).

   3. Shows push notifications (M5) and opens the right screen when one is tapped. The text
      arrives ready for a locked screen: fixed words, never a room or a message (doc 16). */

declare let self: ServiceWorkerGlobalScope;

// The list of shell files is written in here at build time by vite-plugin-pwa (injectManifest).
precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();

// Page addresses get the app itself. /dev pages are for the build only and are not kept.
registerRoute(new NavigationRoute(createHandlerBoundToURL('/index.html'), { denylist: [/^\/dev\//] }));

// A new version takes over at once, but the page in front of her is not reloaded under her
// fingers: the app reloads itself the next time she opens it (src/pwa/register.ts).
self.addEventListener('install', () => {
  void self.skipWaiting();
});
self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

// A notification from the server (supabase/functions/send-push).
self.addEventListener('push', (event) => {
  let data: { title?: string; body?: string; link?: string; tag?: string };
  try {
    data = event.data?.json() ?? {};
  } catch {
    data = {};
  }
  event.waitUntil(
    self.registration.showNotification(data.title ?? 'Creston Hub', {
      body: data.body ?? '',
      tag: data.tag,
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      data: { link: typeof data.link === 'string' && data.link.startsWith('/') ? data.link : '/' },
    }),
  );
});

// Tapping it opens the app at the screen it points to, reusing an open window when there is one.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const link = (event.notification.data as { link?: string } | undefined)?.link ?? '/';
  event.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const win = wins[0];
      if (win) {
        await win.focus();
        await win.navigate(link);
        return;
      }
      await self.clients.openWindow(link);
    })(),
  );
});
