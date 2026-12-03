import { clockWords, shortWeekday } from '../../lib/dates.ts';
import {
  canChoose,
  closesAt,
  CHOICES,
  MEALS,
  type Day,
  type Meal,
  type MealSettings,
  type Variant,
} from '../../lib/meals.ts';

/* Words for meals, from prototype v4.2 (`MEALS`), with two decisions recorded in doc 12:
   G10, no serving times anywhere (none is confirmed and no setting holds them), and G1, no prices.
   Every deadline in the copy is read from settings, never written in. */

export const MEAL_LABEL: Record<Meal, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner' };
export const MEAL_CODE: Record<Meal, string> = { breakfast: 'B', lunch: 'L', dinner: 'D' };
export const NOT_EATING: Record<Meal, string> = {
  breakfast: 'No breakfast',
  lunch: 'No lunch',
  dinner: 'No dinner',
};

export const OPTION_LABEL: Record<Meal, Partial<Record<Variant, string>>> = {
  breakfast: { normal: 'Yes, breakfast' },
  lunch: { normal: 'In the dining room', packed: 'Packed, to take with me' },
  dinner: { normal: 'With everyone', late: 'Late dinner' },
};

/** "breakfast", "packed lunch", "late dinner". */
export function mealWord(meal: Meal, variant: Variant | null): string {
  if (meal === 'lunch' && variant === 'packed') return 'packed lunch';
  if (meal === 'dinner' && variant === 'late') return 'late dinner';
  return meal;
}

type Deadline = { days_before: number; at: string };

function readDeadline(v: unknown): Deadline | null {
  if (!v || typeof v !== 'object') return null;
  const d = v as Record<string, unknown>;
  const days = Number(d.days_before);
  if (!Number.isInteger(days) || typeof d.at !== 'string') return null;
  return { days_before: days, at: d.at };
}

function whenWords(d: Deadline): string {
  const day =
    d.days_before === 0
      ? 'on the day'
      : d.days_before === 1
        ? 'the night before'
        : `${d.days_before} days before`;
  return `${clockWords(d.at)} ${day}`;
}

function joinAnd(words: string[]): string {
  if (words.length <= 1) return words.join('');
  return `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
}

/** "Lunch and dinner close at 9am on the day. Breakfast and a packed lunch close at 8pm the night before." */
export function deadlineSentences(settings: MealSettings): string {
  const choices: [string, unknown][] = [
    ['breakfast', settings['meal.breakfast.closes']],
    ['lunch', settings['meal.lunch.closes']],
    ['a packed lunch', settings['meal.packed_lunch.closes']],
    ['dinner', settings['meal.dinner.closes']],
  ];
  const groups = new Map<string, { d: Deadline; names: string[] }>();
  for (const [name, raw] of choices) {
    const d = readDeadline(raw);
    if (!d) continue;
    const key = `${d.days_before}|${d.at}`;
    if (!groups.has(key)) groups.set(key, { d, names: [] });
    groups.get(key)!.names.push(name);
  }
  // Same day deadlines first, as the prototype reads.
  return [...groups.values()]
    .sort((a, b) => a.d.days_before - b.d.days_before)
    .map(({ d, names }) => {
      const subject = joinAnd(names);
      return `${subject.charAt(0).toUpperCase()}${subject.slice(1)} close${names.length === 1 ? 's' : ''} at ${whenWords(d)}.`;
    })
    .join(' ');
}

/** Headline of the week view: how many of today's meals are still open. */
export function openTodayHeadline(settings: MealSettings, now: Date, today: Day): string {
  const open = MEALS.filter((m) => CHOICES[m].some((v) => canChoose(settings, now, today, m, v))).length;
  if (open === 0) return 'Today is closed.';
  if (open === 1) return 'One meal still open today.';
  return `${open === 2 ? 'Two' : 'Three'} meals still open today.`;
}

/** Tail of an option: until when it can be picked, in college time. */
export function untilWords(
  settings: MealSettings,
  now: Date,
  day: Day,
  meal: Meal,
  v: Variant,
  zone: string,
) {
  const c = closesAt(settings, day, meal, v);
  if (!c) return '';
  const time = new Intl.DateTimeFormat('en-AU', {
    timeZone: zone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(c);
  const closeDay = new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(c);
  const nowDay = new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(now);
  const diff = Math.round((Date.parse(closeDay) - Date.parse(nowDay)) / 86_400_000);
  const when =
    diff === 0 ? 'today' : diff === 1 ? 'tomorrow' : diff > 1 ? shortWeekday(closeDay) : 'yesterday';
  return `until ${clockWords(time)}${when ? ` ${when}` : ''}`;
}
