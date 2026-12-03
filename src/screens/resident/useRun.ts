import { useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useSay } from '../../components/say.ts';
import { isClosedError, type MealsData } from './mealsData.ts';

/** Runs a write, then reloads. Says what happened in one line. */
export function useRun(reload: () => void) {
  const say = useSay();
  const [busy, setBusy] = useState(false);
  const run = async (write: () => Promise<unknown>, done?: string): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    try {
      await write();
      if (done) say(done);
      return true;
    } catch (e) {
      say(isClosedError(e) ? 'That has just closed.' : 'Could not save. Check your internet and try again.');
      return false;
    } finally {
      setBusy(false);
      reload();
    }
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
