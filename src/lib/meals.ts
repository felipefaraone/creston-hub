/* Meal rules for the screens (M2). They mirror the database, which stays the authority:
   private.meal_closes_at, the deadline trigger on meal_overrides, and private.meal_marks_on.
   The screens use these to show what is open and what she is down for; a write the database
   refuses is still refused, whatever the screen thought. */

export type Meal = 'breakfast' | 'lunch' | 'dinner';
export type Variant = 'normal' | 'packed' | 'late';

export const MEALS: Meal[] = ['breakfast', 'lunch', 'dinner'];

/** The choices each meal offers (packed is lunch only, late is dinner only). */
export const CHOICES: Record<Meal, Variant[]> = {
  breakfast: ['normal'],
  lunch: ['normal', 'packed'],
  dinner: ['normal', 'late'],
};

export type Deadline = { days_before: number; at: string };

/** The settings rows the meal rules read, as stored (`settings.value`). */
export type MealSettings = {
  'college.timezone'?: unknown;
  'meal.breakfast.closes'?: unknown;
  'meal.packed_lunch.closes'?: unknown;
  'meal.lunch.closes'?: unknown;
  'meal.dinner.closes'?: unknown;
};

function settingKey(meal: Meal, variant: Variant): keyof MealSettings {
  if (meal === 'breakfast') return 'meal.breakfast.closes';
  if (meal === 'lunch') return variant === 'packed' ? 'meal.packed_lunch.closes' : 'meal.lunch.closes';
  return 'meal.dinner.closes';
}

function readDeadline(value: unknown): Deadline | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  const days = Number(v.days_before);
  const at = v.at;
  if (!Number.isInteger(days) || days < 0 || days > 7) return null;
  if (typeof at !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(at)) return null;
  return { days_before: days, at };
}

function readZone(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    new Intl.DateTimeFormat('en-AU', { timeZone: value });
    return value;
  } catch {
    return null;
  }
}

// ---- dates in the college time zone ------------------------------------------------

/** A calendar day as YYYY-MM-DD. */
export type Day = string;

export function addDays(day: Day, n: number): Day {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** ISO weekday, 1 Monday to 7 Sunday. */
export function isoWeekday(day: Day): number {
  const w = new Date(`${day}T00:00:00Z`).getUTCDay();
  return w === 0 ? 7 : w;
}

/** The calendar day of a moment, in a time zone. */
export function dayIn(moment: Date, timeZone: string): Day {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(moment);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** The college day a moment falls on (never the UTC day, review 5 Dec). */
export const dayOf = (iso: string, timeZone: string): Day => dayIn(new Date(iso), timeZone);

/** The last college day something is up, given the moment it comes down. */
export const lastDayBefore = (iso: string, timeZone: string): Day =>
  dayIn(new Date(Date.parse(iso) - 1), timeZone);

/** How far a time zone is ahead of UTC at a moment, in minutes. */
function offsetMinutes(moment: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(moment);
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'), n('second'));
  return Math.round((asUtc - moment.getTime()) / 60000);
}

/** The moment a wall clock time happens on a day in a time zone (as Postgres
    `timestamp at time zone tz` does). */
export function wallTime(day: Day, time: string, timeZone: string): Date {
  const [h, m] = time.split(':').map(Number);
  const guess = Date.UTC(
    Number(day.slice(0, 4)),
    Number(day.slice(5, 7)) - 1,
    Number(day.slice(8, 10)),
    h,
    m,
  );
  let moment = new Date(guess - offsetMinutes(new Date(guess), timeZone) * 60000);
  // Second pass for the hour around a daylight saving change.
  moment = new Date(guess - offsetMinutes(moment, timeZone) * 60000);
  return moment;
}

/** Monday of the week a day falls in. */
export function mondayOf(day: Day): Day {
  return addDays(day, 1 - isoWeekday(day));
}

// ---- deadlines --------------------------------------------------------------------------

/** When a choice closes, or null when its deadline is missing or malformed (closed). */
export function closesAt(settings: MealSettings, day: Day, meal: Meal, variant: Variant): Date | null {
  const zone = readZone(settings['college.timezone']);
  const deadline = readDeadline(settings[settingKey(meal, variant)]);
  if (!zone || !deadline) return null;
  return wallTime(addDays(day, -deadline.days_before), deadline.at, zone);
}

export function isOpen(settings: MealSettings, now: Date, day: Day, meal: Meal, variant: Variant): boolean {
  const c = closesAt(settings, day, meal, variant);
  return c !== null && now.getTime() < c.getTime();
}

/** A choice can be picked while it is open. "Not eating" goes with the normal choice's deadline,
    as the database decides (meal_override_rules checks 'normal' for not eating). */
export function canChoose(
  settings: MealSettings,
  now: Date,
  day: Day,
  meal: Meal,
  choice: Variant | null,
): boolean {
  return isOpen(settings, now, day, meal, choice ?? 'normal');
}

/** Going back to the usual week needs every choice of the meal open (doc 15 part 2). */
export function canClear(settings: MealSettings, now: Date, day: Day, meal: Meal): boolean {
  return CHOICES[meal].every((v) => isOpen(settings, now, day, meal, v));
}

// ---- marks -------------------------------------------------------------------------------

export type Override = { on_date: Day; meal: Meal; eating: boolean; variant: Variant | null };
export type PatternVersion = {
  applies_from_date: Day;
  applies_from_meal: Meal;
  slots: { weekday: number; meal: Meal; variant: Variant }[];
};

export type Mark = {
  /** null means not eating. */
  variant: Variant | null;
  /** Where the answer comes from: a change for that day, her usual week, or nothing at all. */
  source: 'day' | 'usual' | 'none';
};

const mealOrder = (m: Meal) => MEALS.indexOf(m);

/** The usual week version in force for a meal on a day (latest start point not after it). */
export function versionFor(versions: PatternVersion[], day: Day, meal: Meal): PatternVersion | null {
  let best: PatternVersion | null = null;
  for (const v of versions) {
    const starts =
      v.applies_from_date < day ||
      (v.applies_from_date === day && mealOrder(v.applies_from_meal) <= mealOrder(meal));
    if (!starts) continue;
    if (
      !best ||
      v.applies_from_date > best.applies_from_date ||
      (v.applies_from_date === best.applies_from_date &&
        mealOrder(v.applies_from_meal) > mealOrder(best.applies_from_meal))
    )
      best = v;
  }
  return best;
}

/** Her mark for a meal: a change for that day, else her usual week, else not eating. */
export function markFor(overrides: Override[], versions: PatternVersion[], day: Day, meal: Meal): Mark {
  const o = overrides.find((x) => x.on_date === day && x.meal === meal);
  if (o) return { variant: o.eating ? o.variant : null, source: 'day' };
  const v = versionFor(versions, day, meal);
  if (!v) return { variant: null, source: 'none' };
  const slot = v.slots.find((s) => s.weekday === isoWeekday(day) && s.meal === meal);
  return { variant: slot ? slot.variant : null, source: 'usual' };
}

/** The latest saved usual week, including one that starts at the next open meal. */
export function latestVersion(versions: PatternVersion[]): PatternVersion | null {
  const later = (a: PatternVersion, b: PatternVersion) =>
    a.applies_from_date > b.applies_from_date ||
    (a.applies_from_date === b.applies_from_date &&
      mealOrder(a.applies_from_meal) > mealOrder(b.applies_from_meal));
  return versions.reduce<PatternVersion | null>((best, v) => (!best || later(v, best) ? v : best), null);
}

/** Her usual choice for a meal on a weekday in a version, or null (not eating). */
export function usualFor(version: PatternVersion | null, weekday: number, meal: Meal): Variant | null {
  return version?.slots.find((s) => s.weekday === weekday && s.meal === meal)?.variant ?? null;
}
