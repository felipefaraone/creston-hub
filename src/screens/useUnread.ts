import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

/** How many she has not read. Refreshes when she moves around the app and once a minute. */
export function useUnread(client: SupabaseClient, path: string): number {
  const [n, setN] = useState(0);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const again = () => setTick((t) => t + 1);
    const timer = setInterval(again, 60_000);
    window.addEventListener('creston:notes', again);
    return () => {
      clearInterval(timer);
      window.removeEventListener('creston:notes', again);
    };
  }, []);
  useEffect(() => {
    let live = true;
    client
      .from('notifications')
      .select('id')
      .is('read_at', null)
      .then(({ data }) => live && setN(data?.length ?? 0));
    return () => {
      live = false;
    };
  }, [client, path, tick]);
  return n;
}
