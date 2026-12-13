import { Select } from './Select.tsx';
import { clockWords, niceDay } from '../lib/dates.ts';
import { addDays, type Day } from '../lib/meals.ts';

/* Date and time pickers built on the app's own dropdown, as prototype v4.2 has them (`DatePick`,
   `TimePick`: "so nothing opens an iPhone wheel"; 003 §6). A date is one line in a list of days,
   "Fri 20 Feb"; a time is one of the half hours of the day. Ranges of days (away) keep the month
   calendar, as the prototype does. */

/** "Today", "Tomorrow", "Yesterday", then "Fri 20 Feb" (with the year when it is not this one). */
export const dayLabel = (d: Day, today: Day) =>
  d === today
    ? 'Today'
    : d === addDays(today, 1)
      ? 'Tomorrow'
      : d === addDays(today, -1)
        ? 'Yesterday'
        : d.slice(0, 4) === today.slice(0, 4)
          ? niceDay(d)
          : `${niceDay(d)} ${d.slice(0, 4)}`;

export function DatePick({
  label: name = 'Day',
  value,
  today,
  min,
  days = 120,
  back,
  none,
  onPick,
}: {
  /** What the date is, for screen readers. */
  label?: string;
  value: Day | null;
  today: Day;
  /** The first day offered; today when not given. */
  min?: Day;
  /** How many days ahead are offered. */
  days?: number;
  /** Instead, this many days up to today, newest first (for something that has happened). */
  back?: number;
  /** Words for "no date", when leaving it empty is allowed. */
  none?: string;
  onPick: (d: Day | null) => void;
}) {
  const from = min ?? today;
  const list: Day[] = back
    ? Array.from({ length: back }, (_, i) => addDays(today, -i))
    : Array.from({ length: days }, (_, i) => addDays(from, i));
  if (value && !list.includes(value)) list.unshift(value);
  return (
    <Select
      label={name}
      value={value ?? ''}
      placeholder={none ?? 'Pick a day'}
      options={[
        ...(none ? [{ value: '', label: none }] : []),
        ...list.map((d) => ({ value: d, label: dayLabel(d, today) })),
      ]}
      onChange={(v) => onPick(v ? (v as Day) : null)}
    />
  );
}

const HALF_HOURS = Array.from({ length: 35 }, (_, i) => {
  const m = 6 * 60 + i * 30;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${m % 60 ? '30' : '00'}`;
});

export function TimePick({
  label: name,
  value,
  after,
  none,
  shape,
  disabled,
  onPick,
}: {
  label: string;
  /** "18:30", or empty for none. */
  value: string;
  /** Only times later than this are offered. */
  after?: string;
  /** Words for "no time", when leaving it empty is allowed. */
  none?: string;
  shape?: 'field' | 'state';
  disabled?: boolean;
  onPick: (t: string) => void;
}) {
  const v = value.slice(0, 5);
  const list = [...HALF_HOURS];
  if (v && !list.includes(v)) list.push(v);
  return (
    <Select
      label={name}
      shape={shape}
      disabled={disabled}
      value={v}
      placeholder={none ?? 'Pick a time'}
      options={[
        ...(none ? [{ value: '', label: none }] : []),
        ...list
          .sort()
          .filter((t) => !after || t > after)
          // Said the Australian way, "6:30pm", stored as 18:30 (13 Dec).
          .map((t) => ({ value: t, label: clockWords(t) })),
      ]}
      onChange={onPick}
    />
  );
}
