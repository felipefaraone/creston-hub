import { useState } from 'react';
import { Chip, fieldClass } from '../../components/Controls.tsx';
import { niceDay, shortDate, shortWeekday } from '../../lib/dates.ts';
import { MEALS, type Day, type Meal, type Variant } from '../../lib/meals.ts';
import { MEAL_LABEL } from '../resident/mealCopy.ts';
import {
  countDay,
  DIET_LABEL,
  KITCHEN_DAYS,
  residentMark,
  type KitchenData,
  type Resident,
} from './kitchenData.ts';
import { addDays } from '../../lib/meals.ts';

/* The kitchen count, ported from prototype v4.2 (`MealNames`, `WeekCounts`, `KTaday` .count .cbox,
   .tw .mm tables). Tables: muted small caps header, regular body, right aligned tabular numbers,
   today's row tinted (003 §6). No serving times (G10). */

const ALT_WORD: Record<Meal, string | null> = { breakfast: null, lunch: 'packed', dinner: 'late' };

const th =
  'border-b border-rule py-[11px] text-left font-mono text-t6 font-medium tracking-[0.08em] whitespace-nowrap text-mute uppercase';
const td = 'border-b border-line py-3 align-top text-t4 [tr:last-child_&]:border-b-0';
const num = 'text-right font-mono font-medium tabular-nums';
// Cell padding: wide in the week table; narrow on a phone in the names table so it fits without scrolling.
const pad = 'px-[15px]';
const padMeal = 'px-1 tablet:px-[15px]';

/** The three big numbers: who is in the dining room for each meal, guests included. */
export function CountBoxes({ data, day }: { data: KitchenData; day: Day }) {
  const c = countDay(data, day);
  return (
    <div className="mt-gin grid grid-cols-3 gap-2 tablet:gap-[10px]">
      {MEALS.map((m) => {
        const alt = ALT_WORD[m];
        return (
          <section
            key={m}
            aria-label={`${MEAL_LABEL[m]} count`}
            className="flex min-w-0 flex-col rounded-card border border-rule bg-paper px-3 py-[13px] tablet:px-4 tablet:py-[15px]"
          >
            <div data-count className="font-mono text-count leading-none font-semibold tracking-[-0.03em]">
              {c[m].normal + c[m].guests}
            </div>
            <div className="mt-[7px] text-t3 font-semibold">{MEAL_LABEL[m]}</div>
            <div className="mt-[3px] font-mono text-t5 text-mute">
              {c[m].guests === 0 ? 'No guests' : c[m].guests === 1 ? '1 guest' : `${c[m].guests} guests`}
            </div>
            <div className="mt-[11px] border-t border-line pt-[10px] text-t5 text-body tablet:text-t4">
              {alt ? (
                <>
                  <b className="font-mono">{c[m].alt}</b> {alt === 'packed' ? 'packed lunch' : 'late dinner'}
                </>
              ) : (
                <span className="text-mute">All in the dining room</span>
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}

/** Numbers for the seven days ahead, for shopping and prep. */
export function WeekCounts({ data, onDay }: { data: KitchenData; onDay?: (d: Day) => void }) {
  const days = Array.from({ length: KITCHEN_DAYS }, (_, i) => addDays(data.today, i));
  return (
    <div className="mt-gin overflow-x-auto rounded-card border border-rule bg-paper">
      <table className="w-full min-w-[540px] border-collapse">
        <thead>
          <tr>
            <th className={`${th} ${pad}`}>Day</th>
            <th className={`${th} ${pad} text-right`}>Breakfast</th>
            <th className={`${th} ${pad} text-right`}>Lunch</th>
            <th className={`${th} ${pad} text-right`}>Packed</th>
            <th className={`${th} ${pad} text-right`}>Dinner</th>
            <th className={`${th} ${pad} text-right`}>Late dinner</th>
          </tr>
        </thead>
        <tbody>
          {days.map((d) => {
            const c = countDay(data, d);
            return (
              <tr key={d} data-day={d} className={d === data.today ? 'bg-wash' : undefined}>
                <td className={`${td} ${pad}`}>
                  {onDay ? (
                    <button
                      type="button"
                      className="border-0 bg-transparent p-0 text-left"
                      onClick={() => onDay(d)}
                      aria-label={`Names for ${niceDay(d)}`}
                    >
                      <span className="block text-t4 font-medium underline underline-offset-3">
                        {shortWeekday(d)}
                      </span>
                      <span className="block font-mono text-t5 text-mute">{shortDate(d)}</span>
                    </button>
                  ) : (
                    <>
                      <span className="block text-t4 font-medium">{shortWeekday(d)}</span>
                      <span className="block font-mono text-t5 text-mute">{shortDate(d)}</span>
                    </>
                  )}
                </td>
                <td className={`${td} ${pad} ${num}`}>{c.breakfast.normal + c.breakfast.guests}</td>
                <td className={`${td} ${pad} ${num}`}>{c.lunch.normal + c.lunch.guests}</td>
                <td className={`${td} ${pad} ${num}`}>{c.lunch.alt}</td>
                <td className={`${td} ${pad} ${num}`}>{c.dinner.normal + c.dinner.guests}</td>
                <td className={`${td} ${pad} ${num}`}>{c.dinner.alt}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const cellWord = (meal: Meal, v: Variant | null) =>
  v === null ? 'No' : v === 'normal' ? 'Yes' : ALT_WORD[meal]!;

function Cell({
  meal,
  v,
  label,
  onClick,
}: {
  meal: Meal;
  v: Variant | null;
  label: string;
  onClick?: () => void;
}) {
  const cls = `inline-flex h-[34px] min-w-[52px] items-center justify-center rounded-chip border px-[6px] font-mono tablet:min-w-16 tablet:px-[10px] text-t5 font-semibold ${
    v === 'normal'
      ? 'border-ink bg-ink text-on-ink'
      : v
        ? 'border-ink bg-paper text-ink'
        : 'border-rule bg-paper text-mute'
  }`;
  return onClick ? (
    <button
      type="button"
      aria-label={`${label}: ${cellWord(meal, v)}`}
      className={`${cls} cursor-pointer hover:shadow-[0_0_0_2px_var(--color-green-soft)]`}
      onClick={onClick}
    >
      {cellWord(meal, v)}
    </button>
  ) : (
    <span role="img" aria-label={`${label}: ${cellWord(meal, v)}`} className={cls}>
      {cellWord(meal, v)}
    </span>
  );
}

/** Names per meal with dietary labels. Housekeeping taps a name or a cell to change her meals. */
export function NamesTable({
  data,
  day,
  onPick,
}: {
  data: KitchenData;
  day: Day;
  /** Housekeeping only: opens the window to change this resident's meals that day. */
  onPick?: (r: Resident) => void;
}) {
  const [q, setQ] = useState('');
  const [onlyGaps, setOnlyGaps] = useState(false);
  const c = countDay(data, day);
  const shown = data.residents.filter(
    (r) =>
      r.full_name.toLowerCase().includes(q.trim().toLowerCase()) &&
      (!onlyGaps || MEALS.some((m) => residentMark(data, r.id, day, m) === null)),
  );
  const guests = q || onlyGaps ? [] : data.guests.filter((g) => g.on_date === day);
  const host = (id: string) => data.residents.find((r) => r.id === id);
  return (
    <>
      {onPick && (
        <div className="mt-gin flex flex-wrap items-center gap-2 print:hidden">
          <input
            aria-label="Find a resident"
            placeholder="Find a resident"
            className={`${fieldClass} mt-0 max-w-[280px]`}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <Chip on={onlyGaps} onClick={() => setOnlyGaps(!onlyGaps)}>
            Only gaps
          </Chip>
        </div>
      )}
      <div className="mt-gin overflow-x-auto rounded-card border border-rule bg-paper print:overflow-visible">
        <table aria-label={`Names for ${niceDay(day)}`} className="w-full table-fixed border-collapse">
          <thead>
            <tr>
              <th className={`${th} ${pad} sticky left-0 z-[1] w-[36%] bg-wash`}>Resident</th>
              {MEALS.map((m) => (
                <th key={m} className={`${th} ${padMeal} text-center`}>
                  {MEAL_LABEL[m]}
                  <span className="block font-mono text-t5 tracking-normal whitespace-normal normal-case">
                    {c[m].normal + c[m].guests}
                    {ALT_WORD[m] ? ` + ${c[m].alt} ${ALT_WORD[m]}` : ''}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id}>
                <td className={`${td} ${pad} sticky left-0 z-[1] bg-paper`}>
                  {onPick ? (
                    <button
                      type="button"
                      className="border-0 bg-transparent p-0 text-left text-t4 font-medium underline-offset-3 hover:underline"
                      onClick={() => onPick(r)}
                    >
                      {r.full_name}
                    </button>
                  ) : (
                    <span className="block text-t4 font-medium">{r.full_name}</span>
                  )}
                  {r.diets.length > 0 && (
                    <span className="block font-mono text-t5 text-mute">
                      {r.diets.map((d) => DIET_LABEL[d]).join(', ')}
                    </span>
                  )}
                </td>
                {MEALS.map((m) => {
                  const v = residentMark(data, r.id, day, m);
                  return (
                    <td key={m} className={`${td} ${padMeal} py-[6px]! text-center`}>
                      <Cell
                        meal={m}
                        v={v}
                        label={`${MEAL_LABEL[m]} for ${r.full_name}`}
                        onClick={onPick ? () => onPick(r) : undefined}
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
            {shown.length === 0 && (
              <tr>
                <td colSpan={4} className={`${td} ${pad} text-mute`}>
                  {data.residents.length === 0 ? 'No residents yet.' : 'Nobody matches.'}
                </td>
              </tr>
            )}
            {guests.map((g) => (
              <tr key={g.id} className="bg-wash">
                <td className={`${td} ${pad} sticky left-0 z-[1] bg-wash`}>
                  <span className="block text-t4 font-medium">{g.guest_names ?? 'Guest'}</span>
                  <span className="block font-mono text-t5 text-mute">
                    Guest of {host(g.host_person_id)?.full_name.split(' ')[0] ?? 'a resident'}
                    {g.diet ? `, ${DIET_LABEL[g.diet]}` : ''}
                  </span>
                </td>
                {MEALS.map((m) => (
                  <td key={m} className={`${td} ${padMeal} py-[6px]! text-center`}>
                    <Cell
                      meal={m}
                      v={m === g.meal ? 'normal' : null}
                      label={`${MEAL_LABEL[m]} for guest ${g.guest_names ?? ''}`.trim()}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

/* A paper copy of the day for the kitchen (M5 review): during the parallel run with Homebook
   (doc 08, condition 3) the kitchen may want the list on the bench. Prints the counts and the
   names table only; menus, search and buttons are left off the page. */
export function PrintDay() {
  return (
    <div className="mt-2 flex print:hidden">
      <button
        type="button"
        onClick={() => window.print()}
        className="inline-flex min-h-tap-sm items-center rounded-control border border-rule bg-paper px-[13px] text-t4 font-semibold text-body"
      >
        Print this day
      </button>
    </div>
  );
}
