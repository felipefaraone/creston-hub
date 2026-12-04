import { useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ScreenProps } from '../registry.ts';
import { Card, Row } from '../../components/Row.tsx';
import { Group } from '../../components/Group.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { useSheet } from '../../components/useSheet.ts';
import { useSay } from '../../components/say.ts';
import { Button, Buttons, Chip, Hint, Opt, Seg, Title } from '../../components/Controls.tsx';
import { clockWords, dayRange, longDate, shortWeekday } from '../../lib/dates.ts';
import { addDays, CHOICES, MEALS, type Day, type Meal, type Variant } from '../../lib/meals.ts';
import { refusalWords, useNow, zoneOf } from '../resident/mealsData.ts';
import { deadlineSentences, MEAL_LABEL, NOT_EATING, OPTION_LABEL } from '../resident/mealCopy.ts';
import { CountBoxes, NamesTable, PrintDay, WeekCounts } from './Counts.tsx';
import {
  KITCHEN_DAYS,
  neverSetUp,
  residentMark,
  setResidentMeal,
  useKitchenData,
  type KitchenData,
  type Resident,
} from './kitchenData.ts';
import { housekeepingTodayLede } from './kitchenCopy.ts';

/* Housekeeping Meals (prototype `StaffMeals`, `MealNames`, `HKMealEdit`, `WeekCounts`), M2 item 5.
   Who is eating today, tomorrow or any day this week, with names and dietary labels, and the
   week's numbers. Housekeeping changes any resident's meal at any time (003 §2); she is told by
   the database (migration 15). G11: a tap opens her day in a window, one deliberate change at a
   time, rather than cycling a cell (each change sends her a notice). */

const nowWords = (now: Date, zone: string) =>
  clockWords(
    new Intl.DateTimeFormat('en-AU', {
      timeZone: zone,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(now),
  );

function ResidentDay({
  client,
  data,
  resident,
  day,
  onDone,
}: {
  client: SupabaseClient;
  data: KitchenData;
  resident: Resident;
  day: Day;
  onDone: () => Promise<boolean>;
}) {
  const say = useSay();
  const [busy, setBusy] = useState(false);
  const first = resident.nickname || resident.full_name.split(' ')[0];
  const set = async (meal: Meal, v: Variant | null) => {
    if (busy || residentMark(data, resident.id, day, meal) === v) return;
    setBusy(true);
    let ok = false;
    try {
      await setResidentMeal(client, resident.id, day, meal, v);
      ok = true;
    } catch (e) {
      say(refusalWords(e));
    }
    // Stay busy until the table shows the result, so a second tap starts from it.
    await onDone();
    setBusy(false);
    if (ok) say(`Changed, and ${first} has been told.`);
  };
  return (
    <>
      <p className="m-0 mb-3 text-t4 text-body">
        Change what {first} is down for on {longDate(day)}. She is told, so there is no argument later.
      </p>
      {MEALS.map((meal) => {
        const cur = residentMark(data, resident.id, day, meal);
        return (
          <section key={meal} className="mb-[18px]" aria-label={MEAL_LABEL[meal]}>
            <h3 className="m-0 mb-[2px] text-t2 font-semibold tracking-[-0.022em]">{MEAL_LABEL[meal]}</h3>
            {CHOICES[meal].map((v) => (
              <Opt key={v} on={cur === v} onClick={() => void set(meal, v)}>
                {OPTION_LABEL[meal][v]}
              </Opt>
            ))}
            <Opt on={cur === null} onClick={() => void set(meal, null)}>
              {NOT_EATING[meal]}
            </Opt>
          </section>
        );
      })}
    </>
  );
}

export function HousekeepingMeals({ client }: ScreenProps) {
  const { data, failed, reload } = useKitchenData(client, true);
  const now = useNow();
  const [view, setView] = useState<'day' | 'week'>('day');
  const [day, setDay] = useState<Day | null>(null);
  const sheet = useSheet<Resident>();

  if (!data) {
    return (
      <>
        <Title eyebrow="Meals" title={failed ? 'Cannot connect' : 'Who is eating today.'} />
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
  const shown = day ?? data.today;
  const tomorrow = addDays(data.today, 1);
  const seg =
    view === 'week' ? 'week' : shown === data.today ? 'today' : shown === tomorrow ? 'tomorrow' : 'other';
  const gaps = neverSetUp(data, shown);
  const away = data.absences ?? [];

  return (
    <>
      <Title
        eyebrow={`Meals · as at ${nowWords(now, zone)}`}
        title={
          view === 'week'
            ? 'The week ahead.'
            : shown === data.today
              ? 'Who is eating today.'
              : `Who is eating on ${shortWeekday(shown)}.`
        }
        lede={
          view === 'week'
            ? 'Numbers for shopping. They firm up as each day closes. Tap a day for names.'
            : shown === data.today
              ? housekeepingTodayLede(data.settings, now, data.today, zone)
              : 'Tap a name to change what she is down for. She is told.'
        }
      />
      <div className="mt-gin print:hidden">
        <Seg
          label="Which day"
          value={seg}
          onChange={(v) => {
            if (v === 'week') setView('week');
            else {
              setView('day');
              setDay(v === 'tomorrow' ? tomorrow : data.today);
            }
          }}
          options={[
            { value: 'today', label: 'Today' },
            { value: 'tomorrow', label: 'Tomorrow' },
            { value: 'week', label: 'This week' },
          ]}
        />
      </div>

      {view === 'week' ? (
        <>
          <WeekCounts
            data={data}
            onDay={(d) => {
              setDay(d);
              setView('day');
            }}
          />
          <div className="mt-3 flex flex-wrap gap-[6px]">
            {Array.from({ length: KITCHEN_DAYS }, (_, i) => addDays(data.today, i)).map((d) => (
              <Chip
                key={d}
                on={false}
                onClick={() => {
                  setDay(d);
                  setView('day');
                }}
              >
                {shortWeekday(d)} names
              </Chip>
            ))}
          </div>
        </>
      ) : (
        <>
          <PrintDay />
          <CountBoxes data={data} day={shown} />
          <NamesTable data={data} day={shown} onPick={(r) => sheet.show(r)} />
          <Hint>Tap a name to change what she is down for. She is told each time.</Hint>
        </>
      )}

      {gaps.length > 0 && (
        <Group title="Never set up their meals">
          <p className="m-0 mb-2 text-t4 text-mute">
            {gaps.map((r) => r.nickname || r.full_name.split(' ')[0]).join(', ')}{' '}
            {gaps.length === 1 ? 'has' : 'have'} no usual week at all, so nothing is counted for{' '}
            {gaps.length === 1 ? 'her' : 'them'}. Most likely just arrived.
          </p>
        </Group>
      )}

      <Group title="Away this week">
        {away.length === 0 ? (
          <div className="rounded-banner border border-dashed border-rule bg-paper px-4 py-[18px] text-t4 text-mute">
            Nobody has told us they are away.
          </div>
        ) : (
          <Card>
            {away.map((a) => (
              <Row
                key={a.id}
                title={data.residents.find((r) => r.id === a.person_id)?.full_name ?? 'A resident'}
                subtitle={`${dayRange(a.starts_on, a.ends_on)}. Already out of the numbers.`}
              />
            ))}
          </Card>
        )}
      </Group>
      <Hint>
        {deadlineSentences(data.settings)} The office sets these. The cook sees these same names on her own
        screen.
      </Hint>

      <Sheet open={sheet.open} title={sheet.subject?.full_name ?? ''} onClose={sheet.close}>
        {sheet.subject && (
          <ResidentDay client={client} data={data} resident={sheet.subject} day={shown} onDone={reload} />
        )}
      </Sheet>
    </>
  );
}
