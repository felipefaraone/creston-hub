import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  addDays,
  dayIn,
  markFor,
  MEALS,
  type Day,
  type Meal,
  type PatternVersion,
  type Variant,
} from '../../lib/meals.ts';
import {
  SETTING_KEYS,
  zoneOf,
  type Absence,
  type DayMark,
  type Guest,
  type Settings,
} from '../resident/mealsData.ts';

/* What housekeeping and the cook read for the kitchen count (M2 items 5 and 6), under the access
   rules (doc 15 part 2): every resident's marks, usual weeks, dietary codes and guests. Away
   dates are read by housekeeping only; the cook has no access to them (doc 05 §3).

   Marks are worked out here with the same rule as the database (private.meal_marks_on):
   a change for that day, else the usual week, else not eating. People who have left are never
   counted. A guest counts from the moment she is asked for, unless housekeeping declines (G7). */

export type Diet = 'gluten_free' | 'no_beef' | 'no_meat' | 'no_pork' | 'halal';
export const DIET_LABEL: Record<Diet, string> = {
  gluten_free: 'Gluten free',
  no_beef: 'No beef',
  no_meat: 'No meat',
  no_pork: 'No pork',
  halal: 'Halal',
};

export type Resident = { id: string; full_name: string; nickname: string | null; diets: Diet[] };
export type KitchenGuest = Guest & { host_person_id: string; guests: number };
export type KitchenAbsence = Absence & { person_id: string };

export type KitchenData = {
  settings: Settings;
  today: Day;
  residents: Resident[];
  overrides: (DayMark & { person_id: string })[];
  versions: (PatternVersion & { person_id: string })[];
  guests: KitchenGuest[];
  /** Null for the cook, who cannot read away dates. */
  absences: KitchenAbsence[] | null;
};

/** How many days the kitchen screens load: today and the next six. */
export const KITCHEN_DAYS = 7;

export async function loadKitchen(client: SupabaseClient, withAbsences: boolean): Promise<KitchenData> {
  const s = await client
    .from('settings')
    .select('key, value')
    .in('key', [...SETTING_KEYS]);
  if (s.error) throw s.error;
  const settings: Settings = Object.fromEntries(
    (s.data as { key: string; value: unknown }[]).map((r) => [r.key, r.value]),
  );
  const today = dayIn(new Date(), zoneOf(settings));
  const last = addDays(today, KITCHEN_DAYS - 1);

  const [accounts, overrides, versions, diets, guests, absences] = await Promise.all([
    client.from('accounts').select('person:people(id, full_name, nickname, active)').eq('kind', 'resident'),
    client
      .from('meal_overrides')
      .select('person_id, on_date, meal, eating, variant, changed_by, absence_id')
      .gte('on_date', today)
      .lte('on_date', last),
    client
      .from('meal_patterns')
      .select(
        'person_id, applies_from_date, applies_from_meal, slots:meal_pattern_slots(weekday, meal, variant)',
      ),
    client.from('person_diets').select('person_id, diet'),
    client
      .from('guest_meals')
      .select('id, request_id, host_person_id, on_date, meal, guests, guest_names, status')
      .gte('on_date', today)
      .lte('on_date', last)
      .in('status', ['requested', 'confirmed'])
      .order('on_date'),
    withAbsences
      ? client
          .from('absences')
          .select('id, person_id, starts_on, ends_on')
          .gte('ends_on', today)
          .lte('starts_on', last)
          .order('starts_on')
      : Promise.resolve({ data: null, error: null }),
  ]);
  for (const q of [accounts, overrides, versions, diets, guests, absences]) if (q.error) throw q.error;

  const dietsBy = new Map<string, Diet[]>();
  for (const d of diets.data as { person_id: string; diet: Diet }[]) {
    dietsBy.set(d.person_id, [...(dietsBy.get(d.person_id) ?? []), d.diet]);
  }
  type P = { id: string; full_name: string; nickname: string | null; active: boolean };
  const residents = (accounts.data as unknown as { person: P | null }[])
    .map((a) => a.person)
    .filter((p): p is P => !!p && p.active)
    .map((p) => ({ id: p.id, full_name: p.full_name, nickname: p.nickname, diets: dietsBy.get(p.id) ?? [] }))
    .sort((a, b) => a.full_name.localeCompare(b.full_name));

  return {
    settings,
    today,
    residents,
    overrides: overrides.data as KitchenData['overrides'],
    versions: versions.data as KitchenData['versions'],
    guests: guests.data as KitchenGuest[],
    absences: absences.data as KitchenAbsence[] | null,
  };
}

export function useKitchenData(client: SupabaseClient, withAbsences: boolean) {
  const [data, setData] = useState<KitchenData | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    loadKitchen(client, withAbsences).then(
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
  }, [client, withAbsences, attempt]);
  // The count changes as residents mark meals: read it again every minute while the screen is open.
  useEffect(() => {
    const t = setInterval(() => setAttempt((n) => n + 1), 60_000);
    return () => clearInterval(t);
  }, []);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  return { data, failed, reload };
}

/** A resident's mark for a meal on a day. */
export function residentMark(data: KitchenData, personId: string, day: Day, meal: Meal): Variant | null {
  return markFor(
    data.overrides.filter((o) => o.person_id === personId),
    data.versions.filter((v) => v.person_id === personId),
    day,
    meal,
  ).variant;
}

export type MealCount = { normal: number; alt: number; guests: number };

/** The count for a day: residents in the dining room, packed or late, and guests (who eat normally). */
export function countDay(data: KitchenData, day: Day): Record<Meal, MealCount> {
  const c = Object.fromEntries(MEALS.map((m) => [m, { normal: 0, alt: 0, guests: 0 }])) as Record<
    Meal,
    MealCount
  >;
  for (const r of data.residents) {
    for (const m of MEALS) {
      const v = residentMark(data, r.id, day, m);
      if (v === 'normal') c[m].normal++;
      else if (v) c[m].alt++;
    }
  }
  for (const g of data.guests) if (g.on_date === day) c[g.meal].guests += g.guests;
  return c;
}

/** Residents with no usual week ever saved and nothing marked that day: nobody is cooking for them. */
export function neverSetUp(data: KitchenData, day: Day): Resident[] {
  return data.residents.filter(
    (r) =>
      !data.versions.some((v) => v.person_id === r.id) &&
      !data.overrides.some((o) => o.person_id === r.id && o.on_date === day),
  );
}

/** Housekeeping changes what a resident is down for. No deadline applies; she is told (migration 15). */
export async function setResidentMeal(
  client: SupabaseClient,
  personId: string,
  day: Day,
  meal: Meal,
  variant: Variant | null,
) {
  const { error } = await client
    .from('meal_overrides')
    .upsert(
      { person_id: personId, on_date: day, meal, eating: variant !== null, variant, absence_id: null },
      { onConflict: 'person_id,on_date,meal' },
    );
  if (error) throw error;
}
