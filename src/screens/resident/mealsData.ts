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
      .select('id, request_id, on_date, meal, guest_names, status')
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
  const [attempt, setAttempt] = useState(0);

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
  }, [client, personId, attempt]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  return { data, failed, reload };
}

/** True when the database refused because a deadline passed (or a notice period). */
export function isClosedError(error: unknown): boolean {
  const m = (error as { message?: string } | null)?.message ?? '';
  return /has closed|notice|No open meal/i.test(m);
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

/** A guest: a request to housekeeping plus the structured guest row the kitchen counts (S4).
    If the guest row is refused, the request is withdrawn so nothing is left half made. */
export async function askForGuest(
  client: SupabaseClient,
  personId: string,
  g: { name: string; day: Day; meal: Meal; subject: string },
) {
  const req = await client
    .from('requests')
    .insert({ kind: 'guest', route_to: 'housekeeping', subject: g.subject })
    .select('id')
    .single();
  if (req.error) throw req.error;
  const id = (req.data as { id: string }).id;
  const guest = await client.from('guest_meals').insert({
    request_id: id,
    host_person_id: personId,
    on_date: g.day,
    meal: g.meal,
    guests: 1,
    guest_names: g.name,
    status: 'requested',
  });
  if (guest.error) {
    await client.from('requests').update({ status: 'withdrawn' }).eq('id', id);
    throw guest.error;
  }
}

/** Withdraws a guest housekeeping has not answered yet. */
export async function withdrawGuest(client: SupabaseClient, guest: Guest) {
  const del = await client.from('guest_meals').delete().eq('id', guest.id);
  if (del.error) throw del.error;
  const req = await client.from('requests').update({ status: 'withdrawn' }).eq('id', guest.request_id);
  if (req.error) throw req.error;
}
