import { addMonths, MONTHS, monthCells } from '../lib/dates.ts';
import type { Day } from '../lib/meals.ts';
import { Icon } from './Icon.tsx';

/* A month calendar, ported from prototype v4.2 (.mcal, .rangecal, MonthNav).
   Six rows always; chevron, month name, chevron (003 §6). Picks one day or a range. */

export type CellState = 'end' | 'mid' | 'none';

export function MonthNav({
  month,
  onMonth,
  min,
  max,
}: {
  month: string;
  onMonth: (m: string) => void;
  min?: string;
  max?: string;
}) {
  const nav =
    'grid size-tap flex-none place-items-center rounded-box border border-rule bg-paper text-body disabled:opacity-30';
  return (
    <div className="flex items-center justify-between gap-2">
      <button
        type="button"
        className={nav}
        aria-label="Earlier month"
        disabled={!!min && month <= min}
        onClick={() => onMonth(addMonths(month, -1))}
      >
        <Icon n="chevl" />
      </button>
      <span className="text-t3 font-semibold">
        {MONTHS[Number(month.slice(5, 7)) - 1]} {month.slice(0, 4)}
      </span>
      <button
        type="button"
        className={nav}
        aria-label="Later month"
        disabled={!!max && month >= max}
        onClick={() => onMonth(addMonths(month, 1))}
      >
        <Icon n="chev" />
      </button>
    </div>
  );
}

export function MonthCal({
  month,
  today,
  state,
  disabled,
  onPick,
}: {
  month: string;
  today: Day;
  state: (d: Day) => CellState;
  disabled: (d: Day) => boolean;
  onPick: (d: Day) => void;
}) {
  return (
    <div className="mt-2 grid grid-cols-7 gap-[3px] rounded-card border border-rule bg-paper p-3">
      {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => (
        <div
          key={i}
          aria-hidden
          className="py-[5px] text-center font-mono text-t6 tracking-[0.06em] text-mute"
        >
          {d}
        </div>
      ))}
      {monthCells(month).map((d, i) => {
        if (!d) return <div key={`x${i}`} className="h-[42px]" />;
        const s = state(d);
        const off = disabled(d);
        return (
          <button
            key={d}
            type="button"
            data-day={d}
            aria-pressed={s !== 'none'}
            disabled={off}
            aria-label={d}
            className={`grid h-[42px] place-items-center rounded-chip border border-transparent font-mono text-t4 disabled:cursor-not-allowed disabled:opacity-30 ${
              s === 'end'
                ? 'bg-ink text-on-ink'
                : s === 'mid'
                  ? 'bg-wash text-body'
                  : d === today
                    ? 'bg-green-soft font-semibold text-green'
                    : 'bg-transparent text-body hover:bg-wash'
            }`}
            onClick={() => onPick(d)}
          >
            {Number(d.slice(8, 10))}
          </button>
        );
      })}
    </div>
  );
}
