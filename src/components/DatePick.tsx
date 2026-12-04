import { useState } from 'react';
import { MonthCal, MonthNav } from './MonthCal.tsx';
import { monthOf } from '../lib/dates.ts';
import type { Day } from '../lib/meals.ts';

/* One day picked on the app's own month calendar (003 §6: no native date pickers). */
export function DatePick({
  value,
  today,
  min,
  onPick,
}: {
  value: Day | null;
  today: Day;
  min?: Day;
  onPick: (d: Day) => void;
}) {
  const [month, setMonth] = useState(monthOf(value ?? today));
  return (
    <div className="mt-[6px]">
      <MonthNav month={month} onMonth={setMonth} min={min ? monthOf(min) : undefined} />
      <MonthCal
        month={month}
        today={today}
        state={(d) => (d === value ? 'end' : 'none')}
        disabled={(d) => (min ? d < min : false)}
        onPick={onPick}
      />
    </div>
  );
}
