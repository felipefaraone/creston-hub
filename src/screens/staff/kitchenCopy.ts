import { clockWords } from '../../lib/dates.ts';
import {
  canChoose,
  CHOICES,
  closesAt,
  MEALS,
  type Day,
  type Meal,
  type MealSettings,
} from '../../lib/meals.ts';

/* Words about today's deadlines for housekeeping and the cook, read from settings. */

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const andJoin = (w: string[]) =>
  w.length <= 1 ? w.join('') : `${w.slice(0, -1).join(', ')} and ${w.at(-1)}`;

/** The meals of a day that a resident can still change, and when they close if all at once. */
export function stillOpen(settings: MealSettings, now: Date, day: Day, zone: string) {
  const meals: Meal[] = MEALS.filter((m) => CHOICES[m].some((v) => canChoose(settings, now, day, m, v)));
  // A meal closes when its last choice closes (doc 15 part 5).
  const ends = meals.map((m) =>
    Math.max(...CHOICES[m].map((v) => closesAt(settings, day, m, v)?.getTime() ?? 0)),
  );
  const same = ends.length > 0 && ends.every((e) => e === ends[0]);
  const at = same
    ? clockWords(
        new Intl.DateTimeFormat('en-AU', {
          timeZone: zone,
          hour: '2-digit',
          minute: '2-digit',
          hourCycle: 'h23',
        }).format(new Date(ends[0]!)),
      )
    : null;
  const minutes = same ? Math.ceil((ends[0]! - now.getTime()) / 60_000) : null;
  return { meals, at, minutes, words: cap(andJoin(meals)) };
}

/** "Lunch and dinner close at 9am, in 30 minutes." Minutes only when under two hours. */
function closing(o: ReturnType<typeof stillOpen>): string {
  const verb = o.meals.length === 1 ? 'closes' : 'close';
  if (!o.at) return `${o.words} can still change.`;
  const left =
    o.minutes !== null && o.minutes <= 120 ? `, in ${o.minutes} minute${o.minutes === 1 ? '' : 's'}` : '';
  return `${o.words} ${verb} at ${o.at}${left}.`;
}

export function housekeepingTodayLede(settings: MealSettings, now: Date, today: Day, zone: string): string {
  const o = stillOpen(settings, now, today, zone);
  if (o.meals.length === 0) return "Today's meals have closed. The names are final unless you change one.";
  return `${closing(o)} Residents can still change until then.`;
}

export function cookTodayLede(settings: MealSettings, now: Date, today: Day, zone: string): string {
  const o = stillOpen(settings, now, today, zone);
  if (o.meals.length === 0) return "Closed. Today's names are final.";
  return `${closing(o)} Names can change until then.`;
}
