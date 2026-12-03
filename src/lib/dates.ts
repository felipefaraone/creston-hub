import { addDays, isoWeekday, type Day } from './meals.ts';

/* Words for calendar days, as the prototype writes them. A Day is a college calendar day
   (YYYY-MM-DD), so it is formatted as a plain date with no time zone shift. */

const WEEKDAY = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const dayOfMonth = (d: Day) => Number(d.slice(8, 10));
const monthIndex = (d: Day) => Number(d.slice(5, 7)) - 1;

/** "Mon" */
export const shortWeekday = (d: Day) => WEEKDAY[isoWeekday(d) - 1]!.slice(0, 3);
/** "Monday" */
export const longWeekday = (d: Day) => WEEKDAY[isoWeekday(d) - 1]!;
/** Weekday name from ISO number, 1 Monday to 7 Sunday. */
export const weekdayName = (n: number) => WEEKDAY[n - 1]!;
/** "16 Feb" */
export const shortDate = (d: Day) => `${dayOfMonth(d)} ${MONTHS[monthIndex(d)]!.slice(0, 3)}`;
/** "Monday 16 February" */
export const longDate = (d: Day) => `${longWeekday(d)} ${dayOfMonth(d)} ${MONTHS[monthIndex(d)]}`;
/** "Tue 17 Feb" */
export const niceDay = (d: Day) => `${shortWeekday(d)} ${shortDate(d)}`;
/** "Tue 17 Feb to Fri 20 Feb", or one day. */
export const dayRange = (a: Day, b: Day) => (a === b ? niceDay(a) : `${niceDay(a)} to ${niceDay(b)}`);

/** The seven days of the week starting on a Monday. */
export const weekFrom = (monday: Day): Day[] => Array.from({ length: 7 }, (_, i) => addDays(monday, i));

/** "YYYY-MM" of a day. */
export const monthOf = (d: Day) => d.slice(0, 7);

export function addMonths(month: string, n: number): string {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7)) - 1 + n;
  const yy = y + Math.floor(m / 12);
  const mm = ((m % 12) + 12) % 12;
  return `${yy}-${String(mm + 1).padStart(2, '0')}`;
}

/** The 42 cells of a month calendar, Monday first: always six rows (003 §6). null is outside the month. */
export function monthCells(month: string): (Day | null)[] {
  const first = `${month}-01`;
  const lead = isoWeekday(first) - 1;
  const cells: (Day | null)[] = Array.from({ length: lead }, () => null);
  for (let d = first; monthOf(d) === month; d = addDays(d, 1)) cells.push(d);
  while (cells.length < 42) cells.push(null);
  return cells;
}

/** "9am", "8:30pm", "midnight": how the meal reminder says a time (doc 12 R2). */
export function clockWords(time: string): string {
  const [h, m] = time.split(':').map(Number) as [number, number];
  if (h === 0 && m === 0) return 'midnight';
  if (h === 12 && m === 0) return 'midday';
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}${m ? `:${String(m).padStart(2, '0')}` : ''}${h < 12 ? 'am' : 'pm'}`;
}

/** "Good morning" by the college clock. */
export function greeting(now: Date, zone: string): string {
  const hour = Number(
    new Intl.DateTimeFormat('en-AU', { timeZone: zone, hour: 'numeric', hourCycle: 'h23' }).format(now),
  );
  return hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
}
