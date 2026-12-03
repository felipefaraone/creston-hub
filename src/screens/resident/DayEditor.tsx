import type { Day, Variant } from '../../lib/meals.ts';
import { canChoose, canClear, CHOICES, markFor, MEALS } from '../../lib/meals.ts';
import { Hint, Opt } from '../../components/Controls.tsx';
import { markMeal, clearMeal, zoneOf } from './mealsData.ts';
import { MEAL_LABEL, NOT_EATING, OPTION_LABEL, untilWords } from './mealCopy.ts';
import type { Ctx } from './useRun.ts';

/* One day's meals in a window (prototype `DayEditor`). Used by Meals and by Today. */

export function DayEditor({ day, ctx }: { day: Day; ctx: Ctx }) {
  const { data, now, run, busy, client, personId, accountId } = ctx;
  const zone = zoneOf(data.settings);
  return (
    <>
      {MEALS.map((meal) => {
        const cur = markFor(data.overrides, data.versions, day, meal);
        const row = data.overrides.find((o) => o.on_date === day && o.meal === meal);
        const byOther = row?.changed_by && row.changed_by !== accountId;
        const pick = (v: Variant | null) => {
          if (busy || (cur.source === 'day' && cur.variant === v)) return;
          void run(() => markMeal(client, personId, day, meal, v));
        };
        return (
          <section key={meal} className="mb-[22px]" aria-label={MEAL_LABEL[meal]}>
            <h3 className="m-0 mb-[2px] text-t2 font-semibold tracking-[-0.022em]">{MEAL_LABEL[meal]}</h3>
            {CHOICES[meal].map((v) => {
              const on = cur.variant === v;
              const open = canChoose(data.settings, now, day, meal, v);
              return (
                <Opt
                  key={v}
                  on={on}
                  closed={!open && !on}
                  tail={open ? untilWords(data.settings, now, day, meal, v, zone) : undefined}
                  onClick={() => pick(v)}
                >
                  {OPTION_LABEL[meal][v]}
                </Opt>
              );
            })}
            <Opt
              on={cur.variant === null}
              closed={!canChoose(data.settings, now, day, meal, null) && cur.variant !== null}
              onClick={() => pick(null)}
            >
              {NOT_EATING[meal]}
            </Opt>
            {byOther && <Hint>Housekeeping changed this.</Hint>}
            {cur.source === 'day' && canClear(data.settings, now, day, meal) && (
              <button
                type="button"
                className="mt-1 min-h-8 border-0 bg-transparent p-0 py-1 text-left text-t4 font-semibold text-green underline underline-offset-3"
                onClick={() => !busy && void run(() => clearMeal(client, personId, day, meal))}
              >
                Changed for this day. Go back to my usual week
              </button>
            )}
          </section>
        );
      })}
    </>
  );
}
