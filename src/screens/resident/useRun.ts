import { useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useSay } from '../../components/say.ts';
import { watchForNew } from '../../components/flash.ts';
import { refusalWords, type MealsData } from './mealsData.ts';

/** Runs a write, then reloads, and stays busy until the screen shows what the database holds,
    so a second tap always starts from the result of the first (fresh review M2). */
export function useRun(reload: () => Promise<boolean>, words: (error: unknown) => string = refusalWords) {
  const say = useSay();
  const [busy, setBusy] = useState(false);
  const run = async (write: () => Promise<unknown>, done?: string): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    // Whatever row this adds to the screen is marked for a moment (flash.ts).
    const shown = watchForNew();
    let ok = false;
    try {
      await write();
      ok = true;
    } catch (e) {
      say(words(e));
    }
    const fresh = await reload();
    setBusy(false);
    shown(ok);
    if (ok && done) say(fresh ? done : `${done} Could not refresh: check your internet.`);
    else if (ok && !fresh) say('Saved. Could not refresh: check your internet.');
    return ok;
  };
  return { run, busy };
}

export type Ctx = {
  client: SupabaseClient;
  personId: string;
  accountId: string;
  data: MealsData;
  now: Date;
  run: ReturnType<typeof useRun>['run'];
  busy: boolean;
};
