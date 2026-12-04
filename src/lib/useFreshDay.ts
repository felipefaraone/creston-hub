import { useEffect, useRef } from 'react';
import { dayIn } from './meals.ts';

/* A phone keeps the app in memory overnight. When she comes back to it, or while it stays open,
   the screen must not show yesterday as today (review, 5 Dec): read everything again when the
   college day has changed, or when the app returns to the front after a few minutes away. */

const AWAY_MS = 3 * 60_000;

export function useFreshDay(
  today: string | undefined,
  zone: string | undefined,
  reload: () => Promise<unknown>,
) {
  const hiddenAt = useRef<number | null>(null);
  useEffect(() => {
    if (!today || !zone) return;
    const stale = () => dayIn(new Date(), zone) !== today;
    const onVisible = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt.current = Date.now();
        return;
      }
      const away = hiddenAt.current !== null && Date.now() - hiddenAt.current > AWAY_MS;
      hiddenAt.current = null;
      if (away || stale()) void reload();
    };
    const tick = setInterval(() => {
      if (document.visibilityState === 'visible' && stale()) void reload();
    }, 60_000);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(tick);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [today, zone, reload]);
}
