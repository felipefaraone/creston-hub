import type { Diet } from '../../lib/diets.ts';
import { useFreshDay } from '../../lib/useFreshDay.ts';
import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  addDays,
  dayIn,
  type Day,
  type Meal,
  type MealSettings,
  type Override,
  type PatternVersion,
  type Variant,
} from '../../lib/meals.ts';

/* What the resident Meals and Today screens read and write (G4, doc 12).
   Reads are plain reads under the access rules: she sees only her own rows.
   Writes are plain writes to meal_overrides plus the functions in doc 15 part 2.
   The database is the authority: a late write is refused whatever the screen showed. */

export const SETTING_KEYS = [
  'college.timezone',
  'meal.breakfast.closes',
  'meal.packed_lunch.closes',
  'meal.lunch.closes',
  'meal.dinner.closes',
  'guest.notice_days',
] as const;

export type Settings = MealSettings & { 'guest.notice_days'?: unknown };

export type DayMark = Override & { changed_by: string | null; absence_id: string | null };
export type Absence = { id: string; starts_on: Day; ends_on: Day };
export type GuestStatus = 'requested' | 'confirmed' | 'declined';
export type Guest = {
  id: string;
  request_id: string;
  on_date: Day;
  meal: Meal;
  guest_names: string | null;
  /** Her dietary code, from the same closed list as residents' (change record 007). */
  diet?: Diet | null;
  status: GuestStatus;
};

export type MealsData = {
  settings: Settings;
  today: Day;
  overrides: DayMark[];
  versions: PatternVersion[];
  absences: Absence[];
  guests: Guest[];
};

/** The college's time zone, falling back to Sydney only for working out "today" on screen. */
export function zoneOf(settings: Settings): string {
  const z = settings['college.timezone'];
  return typeof z === 'string' ? z : 'Australia/Sydney';
}

/** A minute clock, so what is open on screen changes as deadlines pass. */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

/** How many days ahead the screens show and load: today and the next six (G8). */
export const DAYS_SHOWN = 7;

export async function loadMeals(client: SupabaseClient, personId: string): Promise<MealsData> {
  const settingsQ = await client
    .from('settings')
    .select('key, value')
    .in('key', [...SETTING_KEYS]);
  if (settingsQ.error) throw settingsQ.error;
  const settings: Settings = Object.fromEntries(
    (settingsQ.data as { key: string; value: unknown }[]).map((r) => [r.key, r.value]),
  );
  const today = dayIn(new Date(), zoneOf(settings));
  const last = addDays(today, DAYS_SHOWN - 1);

  const [overrides, versions, absences, guests] = await Promise.all([
    client
      .from('meal_overrides')
      .select('on_date, meal, eating, variant, changed_by, absence_id')
      .eq('person_id', personId)
      .gte('on_date', today)
      .lte('on_date', last),
    client
      .from('meal_patterns')
      .select('applies_from_date, applies_from_meal, slots:meal_pattern_slots(weekday, meal, variant)')
      .eq('person_id', personId),
    client
      .from('absences')
      .select('id, starts_on, ends_on')
      .eq('person_id', personId)
      .gte('ends_on', today)
      .order('starts_on'),
    client
      .from('guest_meals')
      .select('id, request_id, on_date, meal, guest_names, diet, status')
      .eq('host_person_id', personId)
      .gte('on_date', today)
      .order('on_date'),
  ]);
  for (const q of [overrides, versions, absences, guests]) if (q.error) throw q.error;
  return {
    settings,
    today,
    overrides: overrides.data as DayMark[],
    versions: versions.data as PatternVersion[],
    absences: absences.data as Absence[],
    guests: guests.data as Guest[],
  };
}

export function useMealsData(client: SupabaseClient, personId: string) {
  const [data, setData] = useState<MealsData | null>(null);
  const [failed, setFailed] = useState(false);

  /** Reads everything again. Resolves true when the screen now shows what the database holds. */
  const reload = useCallback(async (): Promise<boolean> => {
    try {
      setData(await loadMeals(client, personId));
      setFailed(false);
      return true;
    } catch {
      setFailed(true);
      return false;
    }
  }, [client, personId]);

  useEffect(() => {
    let live = true;
    loadMeals(client, personId).then(
      (d) => {
        if (!live) return;
        setData(d);
        setFailed(false);
      },
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [client, personId]);

  useFreshDay(data?.today, data ? zoneOf(data.settings) : undefined, reload);
  return { data, failed, reload };
}

/** What to tell her when a write does not go through (fresh review M4). The database's own
    refusals get a plain sentence; only a lost connection mentions the internet. */
export function refusalWords(error: unknown): string {
  const e = (error ?? {}) as { message?: string; code?: string };
  const m = e.message ?? '';
  if (m.startsWith('That is a lot of')) return m;
  if (/has closed|No open meal/i.test(m)) return 'That has just closed.';
  if (/Guests need/i.test(m)) return 'Too late for that day. Guests need more notice.';
  if (/Guest notice is not set/i.test(m))
    return 'Guests cannot be asked for at the moment. Ask housekeeping.';
  if (e.code === '23P01' || /absences_do_not_overlap/.test(m))
    return 'You are already away on some of those days.';
  if (/at most a year/i.test(m)) return 'Away can be at most a year.';
  if (/start in the past/i.test(m)) return 'Away cannot start in the past.';
  if (/Only an active resident/i.test(m)) return 'Your access has changed. Please ask the office.';
  if (/Failed to fetch|NetworkError|Load failed|network/i.test(m) || !e.code) {
    return 'Could not save. Check your internet and try again.';
  }
  return 'That could not be saved. Please try again.';
}

// ---- writes ---------------------------------------------------------------------------------

/** Her choice for one meal on one day. null means not eating. */
export async function markMeal(
  client: SupabaseClient,
  personId: string,
  day: Day,
  meal: Meal,
  variant: Variant | null,
) {
  const { error } = await client.from('meal_overrides').upsert(
    {
      person_id: personId,
      on_date: day,
      meal,
      eating: variant !== null,
      variant,
      absence_id: null,
    },
    { onConflict: 'person_id,on_date,meal' },
  );
  if (error) throw error;
}

/** Back to her usual week for that meal. */
export async function clearMeal(client: SupabaseClient, personId: string, day: Day, meal: Meal) {
  const { error } = await client
    .from('meal_overrides')
    .delete()
    .eq('person_id', personId)
    .eq('on_date', day)
    .eq('meal', meal);
  if (error) throw error;
}

export type Slot = { weekday: number; meal: Meal; variant: Variant };

/** Saves her whole usual week as a new version (S3). Returns where it starts. */
export async function saveUsualWeek(client: SupabaseClient, slots: Slot[]) {
  const { data, error } = await client.rpc('set_my_usual_week', { slots });
  if (error) throw error;
  return (data as { starts_date: Day; starts_meal: Meal }[] | null)?.[0] ?? null;
}

export async function setAway(client: SupabaseClient, startsOn: Day, endsOn: Day) {
  const { error } = await client.rpc('set_away', { starts_on: startsOn, ends_on: endsOn });
  if (error) throw error;
}

export async function cancelAway(client: SupabaseClient, away: string) {
  const { error } = await client.rpc('cancel_away', { away });
  if (error) throw error;
}

/** A guest: one call makes the request to housekeeping and the counted guest together (S4, G7). */
export async function askForGuest(
  client: SupabaseClient,
  g: { name: string; day: Day; meal: Meal; diet?: Diet | null; note?: string },
) {
  const { error } = await client.rpc('ask_for_guest', {
    on_date: g.day,
    meal: g.meal,
    guest_name: g.name,
    diet: g.diet ?? null,
    note: g.note?.trim() || null,
  });
  if (error) throw error;
}

/** Withdraws her guest request; the database takes the guest off the count in the same step. */
export async function withdrawGuest(client: SupabaseClient, guest: Guest) {
  const { data, error } = await client
    .from('requests')
    .update({ status: 'withdrawn' })
    .eq('id', guest.request_id)
    .select('id');
  if (error) throw error;
  if (!data || data.length === 0) throw new Error('Nothing was withdrawn');
}
