import { useEffect, useState } from 'react';
import type { ScreenProps } from '../registry.ts';
import { Card, Row } from '../../components/Row.tsx';
import { DayEditor } from './DayEditor.tsx';
import { useRun, type Ctx } from './useRun.ts';
import { Group } from '../../components/Group.tsx';
import { linkedPart, navigate } from '../../shell/route.ts';
import { DatePick } from '../../components/DatePick.tsx';
import { Select } from '../../components/Select.tsx';
import { DIET_LABEL, DIETS, type Diet } from '../../lib/diets.ts';
import { Sheet } from '../../components/Sheet.tsx';
import { useSheet } from '../../components/useSheet.ts';
import { Button, Buttons, Hint, Label, Opt, Seg, Title, fieldClass } from '../../components/Controls.tsx';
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
  DAYS_SHOWN,
  saveUsualWeek,
  setAway,
  useMealsData,
  useNow,
  withdrawGuest,
  type Absence,
  type Guest,
  type Slot,
} from './mealsData.ts';
import { MEAL_CODE, MEAL_LABEL, mealWord, NOT_EATING, openTodayHeadline, OPTION_LABEL } from './mealCopy.ts';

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
      <p className="m-0 mb-1 text-t4 text-body">Every {weekdayName(weekday)} from now on.</p>
      <Hint>Days you changed stay as they are.</Hint>
      {!version && <Hint>Once it is set, meal reminders stop.</Hint>}
      <div className="mb-4" />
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
        ? `${niceDay(a)}. That day's meals are cleared.`
        : `${dayRange(a, b)}. Meals cleared.`;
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
  const { data, run, busy, client } = ctx;
  const [name, setName] = useState('');
  const [meal, setMeal] = useState<Meal>('dinner');
  const notice = Number(data.settings['guest.notice_days']);
  const noticeOk = Number.isInteger(notice) && notice >= 0;
  const first = addDays(data.today, noticeOk ? notice : 1);
  const [day, setDay] = useState<Day | null>(first);
  const [diet, setDiet] = useState<Diet | ''>('');
  const [note, setNote] = useState('');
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
      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label>Which day</Label>
          <div className="mt-[6px]">
            <DatePick
              label="Which day"
              value={day}
              today={data.today}
              min={first}
              days={60}
              onPick={setDay}
            />
          </div>
        </div>
        <div>
          <Label>Which meal</Label>
          <div className="mt-[6px]">
            <Seg
              label="Which meal"
              value={meal}
              onChange={setMeal}
              options={(['lunch', 'dinner'] as const).map((m) => ({ value: m, label: MEAL_LABEL[m] }))}
            />
          </div>
        </div>
      </div>
      {noticeOk && notice > 0 && (
        <Hint>
          {notice === 1 ? "A day's notice" : `${notice} days' notice`}, so from {niceDay(first)}.
        </Hint>
      )}
      <Label>Dietary need</Label>
      <div className="mt-[6px]">
        <Select
          label="Dietary need"
          value={diet}
          options={[{ value: '', label: 'None' }, ...DIETS.map((d) => ({ value: d, label: DIET_LABEL[d] }))]}
          onChange={(v) => setDiet(v as Diet | '')}
        />
      </div>
      <Label htmlFor="guest-note">For housekeeping (optional)</Label>
      <textarea
        id="guest-note"
        className={fieldClass}
        rows={2}
        maxLength={500}
        value={note}
        placeholder="Anything they should know"
        onChange={(e) => setNote(e.target.value)}
      />
      <Hint>Counted once you send. Housekeeping confirms.</Hint>
      <Buttons className="mt-4">
        <Button
          disabled={!name.trim() || day === null || busy}
          onClick={async () => {
            if (!day) return;
            const who = name.trim();
            const ok = await run(
              () => askForGuest(client, { name: who, day, meal, diet: diet || null, note }),
              `${who} is on the count.`,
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
  // /meals/away and /meals/guest open that form straight away (Help).
  const [link] = useState(linkedPart);
  const sheet = useSheet<Window>(
    link === 'away' ? { kind: 'away' } : link === 'guest' ? { kind: 'guest' } : null,
  );
  useEffect(() => {
    if (link) navigate('/meals', { replace: true });
  }, [link]);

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
        lede={usual ? 'Each week starts from this.' : 'Not marked means not eating.'}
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
                subtitle="Out of the kitchen count."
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
                subtitle={`${niceDay(g.on_date)}. ${GUEST_STATE[g.status]}${g.diet ? `. ${DIET_LABEL[g.diet]}` : ''}`}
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
            subtitle="Clears your meals and tells the kitchen"
            chevron
            onClick={() => sheet.show({ kind: 'away' })}
          />
          <Row
            title="Bring a friend to a meal"
            subtitle="Housekeeping confirms it"
            chevron
            onClick={() => sheet.show({ kind: 'guest' })}
          />
          <Row
            title="Say something about a meal"
            subtitle="Goes to housekeeping"
            chevron
            onClick={() => navigate('/help/meal')}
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
