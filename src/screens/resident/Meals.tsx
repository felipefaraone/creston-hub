import { useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ScreenProps } from '../registry.ts';
import { Card, Row } from '../../components/Row.tsx';
import { Group } from '../../components/Group.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { useSheet } from '../../components/useSheet.ts';
import { useSay } from '../../components/say.ts';
import {
  Button,
  Buttons,
  Chip,
  Hint,
  Label,
  Opt,
  Seg,
  Title,
  fieldClass,
} from '../../components/Controls.tsx';
import { DayRow, Legend, type MarkState } from '../../components/DayRow.tsx';
import { MonthCal, MonthNav, type CellState } from '../../components/MonthCal.tsx';
import {
  addMonths,
  dayRange,
  longDate,
  monthOf,
  niceDay,
  shortDate,
  shortWeekday,
  weekdayName,
} from '../../lib/dates.ts';
import {
  addDays,
  canChoose,
  canClear,
  CHOICES,
  latestVersion,
  markFor,
  MEALS,
  type Day,
  type Meal,
  usualFor,
  type Variant,
} from '../../lib/meals.ts';
import {
  askForGuest,
  cancelAway,
  clearMeal,
  DAYS_SHOWN,
  isClosedError,
  markMeal,
  saveUsualWeek,
  setAway,
  useMealsData,
  useNow,
  withdrawGuest,
  zoneOf,
  type Absence,
  type Guest,
  type MealsData,
  type Slot,
} from './mealsData.ts';
import {
  deadlineSentences,
  MEAL_CODE,
  MEAL_LABEL,
  mealWord,
  NOT_EATING,
  openTodayHeadline,
  OPTION_LABEL,
  untilWords,
} from './mealCopy.ts';

/* Resident Meals, ported from prototype v4.2 (`Meals`, `DayEditor`, `PatEditor`, `Away`, `Guest`).
   Decisions in doc 12: G1 no prices, G2 no feedback shortcut yet, G4 the database decides,
   G7 a guest counts once asked for unless housekeeping declines, G8 the week is today and the
   next six days, G9 her guests are listed with a withdraw while waiting, G10 no serving times. */

const markState = (v: Variant | null): MarkState => (v === null ? 'none' : v === 'normal' ? 'in' : 'alt');
const markLabel = (meal: Meal, v: Variant | null) =>
  v === null ? `No ${meal}` : mealWord(meal, v).replace(/^./, (c) => c.toUpperCase());

function awayOn(absences: Absence[], day: Day): Absence | undefined {
  return absences.find((a) => a.starts_on <= day && day <= a.ends_on);
}

/** Runs a write, then reloads. Says what happened in one line. */
function useRun(reload: () => void) {
  const say = useSay();
  const [busy, setBusy] = useState(false);
  const run = async (write: () => Promise<unknown>, done?: string): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    try {
      await write();
      if (done) say(done);
      return true;
    } catch (e) {
      say(isClosedError(e) ? 'That has just closed.' : 'Could not save. Check your internet and try again.');
      return false;
    } finally {
      setBusy(false);
      reload();
    }
  };
  return { run, busy };
}

type Ctx = {
  client: SupabaseClient;
  personId: string;
  accountId: string;
  data: MealsData;
  now: Date;
  run: ReturnType<typeof useRun>['run'];
  busy: boolean;
};

function DayEditor({ day, ctx }: { day: Day; ctx: Ctx }) {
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

function UsualEditor({ weekday, ctx }: { weekday: number; ctx: Ctx }) {
  const { data, run, busy, client } = ctx;
  const version = latestVersion(data.versions);
  const set = (meal: Meal, v: Variant | null) => {
    if (busy || usualFor(version, weekday, meal) === v) return;
    const kept: Slot[] = (version?.slots ?? []).filter((s) => !(s.weekday === weekday && s.meal === meal));
    const slots = v ? [...kept, { weekday, meal, variant: v }] : kept;
    void run(() => saveUsualWeek(client, slots));
  };
  return (
    <>
      <p className="m-0 mb-4 text-t4 text-body">
        This sets every {weekdayName(weekday)} from now on. Days you have already changed stay as they are.
      </p>
      {MEALS.map((meal) => {
        const cur = usualFor(version, weekday, meal);
        return (
          <section key={meal} className="mb-[22px]" aria-label={MEAL_LABEL[meal]}>
            <h3 className="m-0 mb-[2px] text-t2 font-semibold tracking-[-0.022em]">{MEAL_LABEL[meal]}</h3>
            {CHOICES[meal].map((v) => (
              <Opt key={v} on={cur === v} onClick={() => set(meal, v)}>
                {OPTION_LABEL[meal][v]}
              </Opt>
            ))}
            <Opt on={cur === null} onClick={() => set(meal, null)}>
              {NOT_EATING[meal]}
            </Opt>
          </section>
        );
      })}
    </>
  );
}

function AwayForm({ ctx, onDone }: { ctx: Ctx; onDone: () => void }) {
  const { data, run, busy, client } = ctx;
  const [from, setFrom] = useState<Day | null>(null);
  const [to, setTo] = useState<Day | null>(null);
  const [month, setMonth] = useState(monthOf(data.today));
  const a = from;
  const b = to ?? from;
  const tap = (d: Day) => {
    if (from === null || to !== null) {
      setFrom(d);
      setTo(null);
    } else if (d < from) setFrom(d);
    else if (d === from) setFrom(null);
    else setTo(d);
  };
  const state = (d: Day): CellState =>
    a && b && (d === a || d === b) ? 'end' : a && b && d > a && d < b ? 'mid' : 'none';
  const label =
    a === null || b === null
      ? 'Tap the first day, then the last.'
      : a === b
        ? `${niceDay(a)}. Meals that day cleared.`
        : `${dayRange(a, b)}. Meals cleared, kitchen told.`;
  return (
    <>
      <MonthNav
        month={month}
        onMonth={setMonth}
        min={monthOf(data.today)}
        max={addMonths(monthOf(data.today), 12)}
      />
      <MonthCal
        month={month}
        today={data.today}
        state={state}
        disabled={(d) => d < data.today}
        onPick={tap}
      />
      <Hint>{label}</Hint>
      <Buttons className="mt-[14px]">
        <Button
          disabled={a === null || b === null || busy}
          onClick={async () => {
            if (!a || !b) return;
            const ok = await run(() => setAway(client, a, b), 'Done. Housekeeping and the kitchen see it.');
            if (ok) onDone();
          }}
        >
          I will be away
        </Button>
      </Buttons>
    </>
  );
}

function GuestForm({ ctx, onDone }: { ctx: Ctx; onDone: () => void }) {
  const { data, run, busy, client, personId } = ctx;
  const [name, setName] = useState('');
  const [meal, setMeal] = useState<Meal>('dinner');
  const [day, setDay] = useState<Day | null>(null);
  const notice = Number(data.settings['guest.notice_days']);
  const noticeOk = Number.isInteger(notice) && notice >= 0;
  const days = Array.from({ length: DAYS_SHOWN }, (_, i) => addDays(data.today, i));
  const tooLate = (d: Day) => !noticeOk || d < addDays(data.today, notice);
  return (
    <>
      <Label htmlFor="guest-name">Your friend's name</Label>
      <input
        id="guest-name"
        className={fieldClass}
        value={name}
        maxLength={60}
        autoComplete="off"
        onChange={(e) => setName(e.target.value)}
      />
      <Label>Which day</Label>
      <div className="mt-2 flex flex-wrap gap-[6px]" role="group" aria-label="Which day">
        {days.map((d) => (
          <Chip key={d} on={day === d} disabled={tooLate(d)} onClick={() => setDay(d)}>
            {shortWeekday(d)} {Number(d.slice(8, 10))}
          </Chip>
        ))}
      </div>
      {noticeOk && notice > 0 && (
        <Hint>
          Guests need {notice === 1 ? "a day's" : `${notice} days'`} notice, so the greyed days are too late.
        </Hint>
      )}
      <Label>Which meal</Label>
      <div className="mt-2 flex flex-wrap gap-[6px]" role="group" aria-label="Which meal">
        {(['lunch', 'dinner'] as const).map((m) => (
          <Chip key={m} on={meal === m} onClick={() => setMeal(m)}>
            {MEAL_LABEL[m]}
          </Chip>
        ))}
      </div>
      <Hint>She is counted as soon as you send this. Housekeeping confirms and tells you how to pay.</Hint>
      <Buttons className="mt-4">
        <Button
          disabled={!name.trim() || day === null || busy}
          onClick={async () => {
            if (!day) return;
            const who = name.trim();
            const ok = await run(
              () =>
                askForGuest(client, personId, {
                  name: who,
                  day,
                  meal,
                  subject: `${who} at ${meal}, ${niceDay(day)}`,
                }),
              `${who} is on the count. Housekeeping has it.`,
            );
            if (ok) onDone();
          }}
        >
          Add her to the count
        </Button>
      </Buttons>
    </>
  );
}

function Confirm({
  body,
  label,
  onYes,
  onNo,
}: {
  body: string;
  label: string;
  onYes: () => void;
  onNo: () => void;
}) {
  return (
    <>
      <p className="m-0 text-t4 leading-[1.6] text-body">{body}</p>
      <Buttons className="mt-5">
        <Button onClick={onYes}>{label}</Button>
        <Button kind="quiet" onClick={onNo}>
          Never mind
        </Button>
      </Buttons>
    </>
  );
}

const GUEST_STATE: Record<Guest['status'], string> = {
  requested: 'Waiting',
  confirmed: 'Confirmed',
  declined: 'Declined',
};

type Window =
  | { kind: 'day'; day: Day }
  | { kind: 'usual'; weekday: number }
  | { kind: 'away' }
  | { kind: 'guest' }
  | { kind: 'back'; away: Absence }
  | { kind: 'withdraw'; guest: Guest };

export function Meals({ client, me }: ScreenProps) {
  const personId = me.personId!;
  const { data, failed, reload } = useMealsData(client, personId);
  const now = useNow();
  const { run, busy } = useRun(reload);
  const [view, setView] = useState<'week' | 'usual'>('week');
  const sheet = useSheet<Window>();

  if (!data) {
    return (
      <>
        <Title eyebrow="Meals" title={failed ? 'Cannot connect' : 'Your meals'} />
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

  const ctx: Ctx = { client, personId, accountId: me.accountId, data, now, run, busy };
  const usual = view === 'usual';
  const days = Array.from({ length: DAYS_SHOWN }, (_, i) => addDays(data.today, i));
  const version = latestVersion(data.versions);
  const s = sheet.subject;
  const title = !s
    ? ''
    : s.kind === 'day'
      ? longDate(s.day)
      : s.kind === 'usual'
        ? `Every ${weekdayName(s.weekday)}`
        : s.kind === 'away'
          ? 'Tell us you are away'
          : s.kind === 'guest'
            ? 'Bring a friend'
            : s.kind === 'back'
              ? 'Back in for those days?'
              : 'Withdraw this guest?';

  return (
    <>
      <Title
        eyebrow="Meals"
        title={usual ? 'Your usual week.' : openTodayHeadline(data.settings, now, data.today)}
        lede={
          <span className="block min-h-12">
            {usual
              ? 'Every week starts from this. Changing a single day does not change it.'
              : `Nothing marked means you are not eating. ${deadlineSentences(data.settings)}`}
          </span>
        }
      />

      <div className="mt-gin">
        <Seg
          label="Which week"
          value={view}
          onChange={setView}
          options={[
            { value: 'week', label: 'This week' },
            { value: 'usual', label: 'My usual week' },
          ]}
        />
      </div>

      <div className="mt-gin">
        <Card>
          {usual
            ? [1, 2, 3, 4, 5, 6, 7].map((wd) => (
                <DayRow
                  key={wd}
                  name={weekdayName(wd).slice(0, 3)}
                  date="every week"
                  marks={MEALS.map((m) => {
                    const v = usualFor(version, wd, m);
                    return { code: MEAL_CODE[m], state: markState(v), label: markLabel(m, v) };
                  })}
                  onClick={() => sheet.show({ kind: 'usual', weekday: wd })}
                />
              ))
            : days.map((d) => {
                const changed = data.overrides.some((o) => o.on_date === d && !o.absence_id);
                return (
                  <DayRow
                    key={d}
                    name={shortWeekday(d)}
                    date={shortDate(d)}
                    now={d === data.today}
                    meta={awayOn(data.absences, d) ? 'away' : changed ? 'changed' : undefined}
                    marks={MEALS.map((m) => {
                      const v = markFor(data.overrides, data.versions, d, m).variant;
                      return { code: MEAL_CODE[m], state: markState(v), label: markLabel(m, v) };
                    })}
                    onClick={() => sheet.show({ kind: 'day', day: d })}
                  />
                );
              })}
        </Card>
      </div>
      <Legend />

      {data.absences.length > 0 && (
        <Group title="You are away">
          <Card>
            {data.absences.map((a) => (
              <Row
                key={a.id}
                title={dayRange(a.starts_on, a.ends_on)}
                subtitle="Your meals are out of the kitchen count for those days."
                action={
                  <Button kind="quiet" tiny onClick={() => sheet.show({ kind: 'back', away: a })}>
                    I am not away
                  </Button>
                }
              />
            ))}
          </Card>
        </Group>
      )}

      {data.guests.length > 0 && (
        <Group title="Your guests">
          <Card>
            {data.guests.map((g) => (
              <Row
                key={g.id}
                title={`${g.guest_names ?? 'Guest'} at ${g.meal}`}
                subtitle={`${niceDay(g.on_date)}. ${GUEST_STATE[g.status]}`}
                action={
                  g.status === 'requested' ? (
                    <Button kind="quiet" tiny onClick={() => sheet.show({ kind: 'withdraw', guest: g })}>
                      Withdraw
                    </Button>
                  ) : undefined
                }
              />
            ))}
          </Card>
        </Group>
      )}

      <Group title="Shortcuts">
        <Card>
          <Row
            title="I will be away"
            subtitle="Clears your meals for a run of days and tells the kitchen"
            chevron
            onClick={() => sheet.show({ kind: 'away' })}
          />
          <Row
            title="Bring a friend to a meal"
            subtitle="Housekeeping confirms and tells you how to pay"
            chevron
            onClick={() => sheet.show({ kind: 'guest' })}
          />
        </Card>
      </Group>

      <Sheet open={sheet.open} title={title} onClose={sheet.close}>
        {s?.kind === 'day' && <DayEditor day={s.day} ctx={ctx} />}
        {s?.kind === 'usual' && <UsualEditor weekday={s.weekday} ctx={ctx} />}
        {s?.kind === 'away' && <AwayForm key={String(sheet.open)} ctx={ctx} onDone={sheet.close} />}
        {s?.kind === 'guest' && <GuestForm key={String(sheet.open)} ctx={ctx} onDone={sheet.close} />}
        {s?.kind === 'back' && (
          <Confirm
            body={`Your usual week comes back for ${dayRange(s.away.starts_on, s.away.ends_on)} and the kitchen counts you again. Any meal already closed stays as it is.`}
            label="Yes, I am back"
            onNo={sheet.close}
            onYes={async () => {
              sheet.close();
              await run(() => cancelAway(client, s.away.id), 'Back in. Your usual meals count again.');
            }}
          />
        )}
        {s?.kind === 'withdraw' && (
          <Confirm
            body={`${s.guest.guest_names ?? 'Your guest'} comes off the count for ${s.guest.meal} on ${niceDay(s.guest.on_date)}.`}
            label="Withdraw"
            onNo={sheet.close}
            onYes={async () => {
              sheet.close();
              await run(() => withdrawGuest(client, s.guest), 'Withdrawn.');
            }}
          />
        )}
      </Sheet>
    </>
  );
}
