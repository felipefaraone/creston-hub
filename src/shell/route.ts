import { useEffect, useState } from 'react';

/* The address bar is the tab. No router library (doc 13): one hook and one function.
   The service worker opens the app at any address (M1 step 5), so /meals works offline too. */

const listeners = new Set<() => void>();

export function navigate(path: string, { replace = false } = {}): void {
  if (window.location.pathname === path) return;
  if (replace) window.history.replaceState(null, '', path);
  else window.history.pushState(null, '', path);
  listeners.forEach((l) => l());
}

export function usePath(): string {
  const [path, setPath] = useState(() => window.location.pathname);
  useEffect(() => {
    const update = () => setPath(window.location.pathname);
    listeners.add(update);
    window.addEventListener('popstate', update);
    return () => {
      listeners.delete(update);
      window.removeEventListener('popstate', update);
    };
  }, []);
  return path;
}

/** The part of the address after the tab, for links that open one segment or one thing on a
    screen: /house/guides, /schedule/laundry, /requests/<id>. Read once, when the screen opens. */
export function linkedPart(): string | null {
  return window.location.pathname.replace(/^\/+|\/+$/g, '').split('/')[1] ?? null;
}
