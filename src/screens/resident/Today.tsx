import type { ScreenProps } from '../registry.ts';
import { Card } from '../../components/Row.tsx';
import { Group } from '../../components/Group.tsx';
import { Icon } from '../../components/Icon.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { useSheet } from '../../components/useSheet.ts';
import { Button, Buttons, Title } from '../../components/Controls.tsx';
import { calledName } from '../../auth/me.ts';
import { clockWords, greeting, longDate } from '../../lib/dates.ts';
import {
  canChoose,
  CHOICES,
  closesAt,
  markFor,
  MEALS,
  type Meal,
  type MealSettings,
} from '../../lib/meals.ts';
import { navigate } from '../../shell/route.ts';
import { DayEditor } from './DayEditor.tsx';
import { useRun, type Ctx } from './useRun.ts';
import { useMealsData, useNow, zoneOf } from './mealsData.ts';
import { MEAL_LABEL, mealWord, OPTION_LABEL } from './mealCopy.ts';

/* Resident Today, the spine (prototype `Today`, M2 item 4): the date and greeting, the headline
   of today's meals, her meals today, the "not down for" line while a meal is open, and away today.
   Duties, covers, notices, laundry, birthdays and the night phone arrive with their milestones.
   No serving times (G10), so her day lists meals in order rather than by the clock. */

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const orJoin = (w: string[]) => (w.length <= 1 ? w.join('') : `${w.slice(0, -1).join(', ')} or ${w.at(-1)}`);
const andJoin = (w: string[]) =>
  w.length <= 1 ? w.join('') : `${w.slice(0, -1).join(', ')} and ${w.at(-1)}`;

/** The time the meals close, when they all close at the same time; otherwise nothing. */
function closingTime(settings: MealSettings, day: string, meals: Meal[], zone: string): string | null {
  const times = new Set(
    meals.map((m) => {
      const c = closesAt(settings, day, m, 'normal');
      return c
        ? new Intl.DateTimeFormat('en-AU', {
            timeZone: zone,
            hour: '2-digit',
            minute: '2-digit',
            hourCycle: 'h23',
          }).format(c)
        : '';
    }),
  );
  const [only] = [...times];
  return times.size === 1 && only ? clockWords(only) : null;
}

export function Today({ client, me }: ScreenProps) {
  const personId = me.personId!;
  const { data, failed, reload } = useMealsData(client, personId);
  const now = useNow();
  const { run, busy } = useRun(reload);
  const sheet = useSheet<'day'>();

  if (!data) {
    return (
      <>
        <Title eyebrow="Today" title={failed ? 'Cannot connect' : `Hello, ${calledName(me)}`} />
        {failed && (
          <Buttons className="mt-5">
            <Button kind="quiet" tiny onClick={reload}>
              Try again
            </Button>
          </Buttons>
        )}
      </>
    );
  }

  const zone = zoneOf(data.settings);
  const today = data.today;
  const ctx: Ctx = { client, personId, accountId: me.accountId, data, now, run, busy };
  const marks = MEALS.map((m) => ({ meal: m, v: markFor(data.overrides, data.versions, today, m).variant }));
  const eating = marks.filter((x) => x.v !== null);
  const stillOpen = MEALS.filter((m) => CHOICES[m].some((v) => canChoose(data.settings, now, today, m, v)));
  const unmarked = stillOpen.filter((m) => marks.find((x) => x.meal === m)?.v === null);
  const head =
    eating.length === 0
      ? 'No meals marked today.'
      : `${cap(eating.map((x) => mealWord(x.meal, x.v)).join(', '))}.`;
  const at = (meals: Meal[]) => closingTime(data.settings, today, meals, zone);
  const foot = unmarked.length
    ? `You are not down for ${orJoin(unmarked.map((m) => m))} today.${at(unmarked) ? ` Closes ${at(unmarked)}.` : ''}`
    : stillOpen.length
      ? `${cap(andJoin(stillOpen))} can change${at(stillOpen) ? ` until ${at(stillOpen)}` : ''}.`
      : "Today's meals are closed.";
  const away = data.absences.some((a) => a.starts_on <= today && today <= a.ends_on);

  return (
    <>
      <Title eyebrow={`${longDate(today)} · ${greeting(now, zone)}, ${calledName(me)}`} title={head} />

      {away && (
        <div className="mt-[10px] flex items-start gap-3 rounded-banner border border-l-[3px] border-rule border-l-green bg-paper px-[15px] py-[13px]">
          <span className="flex-none self-center text-mute">
            <Icon n="events" size={19} />
          </span>
          <div className="min-w-0 flex-1">
            <span className="block text-t3 font-semibold tracking-[-0.012em]">You are marked away today</span>
            <span className="mt-[3px] block text-t4 leading-[1.45] text-mute">
              Your meals are out of the kitchen count. Change it on the Meals screen.
            </span>
          </div>
        </div>
      )}

      <Group title="Your day">
        <Card>
          {eating.length === 0 ? (
            <div className="flex min-h-[56px] items-center px-[15px] py-[13px] text-t4 text-mute">
              Nothing on, and you are not down for any meals.
            </div>
          ) : (
            eating.map(({ meal, v }) => (
              <button
                key={meal}
                type="button"
                data-row
                className="flex min-h-[56px] w-full items-start gap-[13px] border-0 border-b border-line bg-transparent last-of-type:border-b-0 px-[15px] py-[13px] text-left text-inherit hover:bg-wash"
                onClick={() => sheet.show('day')}
              >
                <span className="min-w-0 flex-1">
                  <span
                    data-row-title
                    className="block truncate text-t3 font-medium tracking-[-0.012em] text-body"
                  >
                    {MEAL_LABEL[meal]}
                  </span>
                  {v !== 'normal' && v && (
                    <span
                      data-row-subtitle
                      className="mt-[3px] block truncate text-t4 leading-[1.45] text-mute"
                    >
                      {OPTION_LABEL[meal][v]}
                    </span>
                  )}
                </span>
              </button>
            ))
          )}
          <div className="flex items-center justify-between gap-[10px] border-t border-rule bg-wash px-[15px] py-[11px] text-t4 text-body">
            <span>{foot}</span>
            <button
              type="button"
              className="min-h-8 flex-none border-0 bg-transparent py-1 text-t4 font-semibold text-green underline underline-offset-3"
              onClick={() => navigate('/meals')}
            >
              Change meals
            </button>
          </div>
        </Card>
      </Group>

      <Sheet open={sheet.open} title={longDate(today)} onClose={sheet.close}>
        {sheet.subject && <DayEditor day={today} ctx={ctx} />}
      </Sheet>
    </>
  );
}
