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
  lastDayBefore,
  markFor,
  MEALS,
  type Meal,
  type MealSettings,
} from '../../lib/meals.ts';
import { navigate } from '../../shell/route.ts';
import { DayEditor } from './DayEditor.tsx';
import { useRun, type Ctx } from './useRun.ts';
import { useMealsData, useNow, zoneOf } from './mealsData.ts';
import { markNoticeRead, useHouseData, type Notice } from '../house/houseData.ts';
import { BirthdayBanner, LaundryRows, Notices } from './TodayHouse.tsx';
import { niceDay as noticeDay } from '../../lib/dates.ts';
import { MEAL_LABEL, mealWord, OPTION_LABEL } from './mealCopy.ts';
import { houseRefusal, timeWords, typeOf, untimed, useHouse, type Duty } from '../duties/data.ts';
import {
  CoverBanners,
  DutySheet,
  DutyRows,
  LaterThisWeek,
  NightPhone,
  Waiting,
  YourChore,
} from './duties.tsx';

/* Resident Today, the spine (prototype `Today`, M2 item 4, M3): the date and greeting, the
   headline, other residents' cover requests, away today, her duties and meals today, what she is
   waiting on, the night phone tonight, her duties later this week and her chore.
   Notices, laundry and birthdays arrive with M4. No serving times (G10), so her day lists duties
   by the clock, then meals in order. */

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
  const house = useHouse(client, { days: 7 });
  const houseRun = useRun(house.reload, houseRefusal);
  const dutySheet = useSheet<Duty>();
  const h = house.data;
  const homeData = useHouseData(client, me.personId);
  const hd = homeData.data;
  const notice = useSheet<Notice>();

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
  const mine = (h?.duties ?? [])
    .filter((d) => d.person_id === personId && d.on_date === today)
    .sort((a, b) => (a.starts_at ?? '99').localeCompare(b.starts_at ?? '99'));
  const dutyHead = (d: Duty) => {
    const name = h ? (typeOf(h, d)?.name ?? 'Duty') : 'Duty';
    const t = timeWords(d);
    if (t) return `${name} at ${t.split(' to ')[0]}`;
    if (h && typeOf(h, d)?.key === 'cake') return `${name} ${untimed(h, d).words.replace(/^For /, 'for ')}`;
    return `${name} tonight`;
  };
  const head =
    mine.length > 0
      ? `${mine.map(dutyHead).join(', then ')}.`
      : eating.length === 0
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

      {h && <CoverBanners h={h} me={me} client={client} run={houseRun.run} busy={houseRun.busy} />}
      {hd && <BirthdayBanner h={hd} me={me} />}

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
          {h && <DutyRows h={h} me={me} day={today} onOpen={(d) => dutySheet.show(d)} />}
          {hd && <LaundryRows h={hd} me={me} />}
          {eating.length === 0 &&
          mine.length === 0 &&
          !hd?.bookings.some((b) => b.person_id === personId && b.on_date === today) ? (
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

      {hd && (
        <Notices
          h={hd}
          onOpen={(n) => {
            notice.show(n);
            void markNoticeRead(client, me.accountId, n).then(() => homeData.reload());
          }}
        />
      )}

      {h && (
        <>
          <Waiting h={h} me={me} />
          <NightPhone h={h} />
          <LaterThisWeek h={h} me={me} onOpen={(d) => dutySheet.show(d)} />
          <YourChore h={h} me={me} />
        </>
      )}

      <Sheet
        open={dutySheet.open}
        title={h && dutySheet.subject ? (typeOf(h, dutySheet.subject)?.name ?? 'Duty') : 'Duty'}
        onClose={dutySheet.close}
      >
        {h && dutySheet.subject && (
          <DutySheet
            h={h}
            me={me}
            duty={dutySheet.subject}
            client={client}
            run={houseRun.run}
            busy={houseRun.busy}
            onDone={dutySheet.close}
          />
        )}
      </Sheet>

      <Sheet open={notice.open} title={notice.subject?.title ?? ''} onClose={notice.close}>
        {notice.subject && (
          <>
            <p className="m-0 text-t4 leading-[1.55] whitespace-pre-wrap text-body">
              {notice.subject.body || 'No detail was added.'}
            </p>
            <p className="mt-3 mb-0 font-mono text-t5 text-mute">
              Until {noticeDay(lastDayBefore(notice.subject.expires_at, zone))}
            </p>
          </>
        )}
      </Sheet>

      <Sheet open={sheet.open} title={longDate(today)} onClose={sheet.close}>
        {sheet.subject && <DayEditor day={today} ctx={ctx} />}
      </Sheet>
    </>
  );
}
