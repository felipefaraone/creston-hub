import { useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ScreenProps } from '../registry.ts';
import type { Me } from '../../auth/me.ts';
import { Button, Buttons, Empty, Seg, State, Title } from '../../components/Controls.tsx';
import { navigate } from '../../shell/route.ts';
import { useSay } from '../../components/say.ts';
import { Card, Row } from '../../components/Row.tsx';
import { Group } from '../../components/Group.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { useSheet } from '../../components/useSheet.ts';
import { Icon } from '../../components/Icon.tsx';
import { addMonths, clockWords, longDate, MONTHS, monthCells, monthOf, niceDay } from '../../lib/dates.ts';
import { dayIn, wallTime, type Day } from '../../lib/meals.ts';
import { downloadIcs, fileName, googleLink, outlookLink, type CalItem } from '../../lib/ics.ts';
import { useRun } from '../resident/useRun.ts';
import {
  called,
  cakeFor,
  houseRefusal,
  nextBirthday,
  personOf,
  useHouseData,
  type HouseData,
  type HouseEvent,
} from './houseData.ts';

/* Resident Diary, ported from prototype v4.2 `Events`: everything of hers that has a time on it
   (duties, laundry, events she is going to, away days, birthdays) on a month calendar with a
   legend under it, the day's list with what each thing is, then the whole programme month by
   month, what she booked, and two ways to take it with her. Answers to events are hers alone to
   give. The calendar file and the email are built on the phone; nothing is published.
   Not from the prototype, on purpose: no category chips (events hold no category) and the month
   moves with chevrons (003 §6), not Back and Next. */

type Item = {
  key: string;
  day: Day;
  at: string;
  title: string;
  sub: string;
  dot: 'duty' | 'book' | 'event' | 'cake' | 'away';
  event?: HouseEvent;
};

/* The prototype's four colours (.pip): a duty yellow, a booking ink, an event green, a birthday red. */
const DOT: Record<Exclude<Item['dot'], 'away'>, string> = {
  duty: 'var(--color-yellow)',
  book: 'var(--color-ink)',
  event: 'var(--color-green)',
  cake: 'var(--color-red)',
};
const KEY: [keyof typeof DOT, string][] = [
  ['duty', 'Duty'],
  ['book', 'Booking'],
  ['event', 'Going'],
  ['cake', 'Birthday'],
];
/** An away day is hatched, not dotted (.cd.away). */
const HATCH =
  'repeating-linear-gradient(135deg, var(--color-line), var(--color-line) 4px, transparent 4px, transparent 8px)';

const hm = (iso: string, zone: string) =>
  new Intl.DateTimeFormat('en-AU', {
    timeZone: zone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(iso));

const when = (e: HouseEvent, zone: string) => (e.all_day ? 'All day' : clockWords(hm(e.starts_at, zone)));

function itemsOf(h: HouseData, me: Me): Item[] {
  const out: Item[] = [];
  const going = new Set(h.rsvps.filter((r) => r.response === 'yes').map((r) => r.event_id));
  for (const e of h.events) {
    out.push({
      key: `e${e.id}`,
      day: dayIn(new Date(e.starts_at), h.zone),
      at: e.all_day ? 'Day' : hm(e.starts_at, h.zone),
      title: e.title,
      sub: [going.has(e.id) ? 'Going' : e.rsvp_required ? 'Say if you are coming' : null, e.location]
        .filter(Boolean)
        .join(' · '),
      dot: 'event',
      event: e,
    });
  }
  for (const a of h.assignments) {
    if (a.person_id !== me.personId || !a.published_at) continue;
    const t = h.types.find((x) => x.id === a.duty_type_id);
    out.push({
      key: `a${a.id}`,
      day: a.on_date,
      at: a.starts_at ? a.starts_at.slice(0, 5) : t?.key === 'night_phone' ? 'Night' : 'Day',
      title: t?.key === 'cake' ? `Cake for ${called(personOf(h, a.about_person_id))}` : (t?.name ?? 'Duty'),
      sub: 'Your duty',
      dot: 'duty',
    });
  }
  for (const b of h.bookings) {
    if (b.person_id !== me.personId) continue;
    out.push({
      key: `b${b.id}`,
      day: b.on_date,
      at: b.starts_at.slice(0, 5),
      title: b.machine === 'washer' ? 'Washer' : 'Dryer',
      sub: `You booked it, until ${clockWords(b.ends_at.slice(0, 5))}`,
      dot: 'book',
    });
  }
  for (const p of h.people) {
    if (!p.active || !p.birthday_day) continue;
    const on = nextBirthday(p, h.today);
    if (!on) continue;
    const cake = cakeFor(h, p.id, on);
    out.push({
      key: `p${p.id}`,
      day: on,
      at: 'cake',
      title: `${p.full_name}'s birthday`,
      sub: cake ? `${called(personOf(h, cake.person_id))} has the cake` : 'No cake yet',
      dot: 'cake',
    });
  }
  for (const a of h.away) {
    for (let d = a.starts_on; d <= a.ends_on; d = nextDay(d)) {
      out.push({
        key: `w${d}`,
        day: d,
        at: 'all day',
        title: 'You are away',
        sub: 'Your meals are out of the kitchen count',
        dot: 'away',
      });
    }
  }
  return out.sort((a, b) => (a.day + a.at).localeCompare(b.day + b.at));
}

/** The month's weeks, without a trailing week that has none of its days. */
const weeksOf = (month: string) => {
  const cells = monthCells(month);
  while (cells.length > 28 && cells.slice(-7).every((c) => !c)) cells.splice(-7);
  return cells;
};

const nextDay = (d: Day) => {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + 1);
  return t.toISOString().slice(0, 10);
};

export function Diary({ client, me }: ScreenProps) {
  const { data: h, failed, reload } = useHouseData(client, me.personId);
  const { run, busy } = useRun(reload, houseRefusal);
  const [view, setView] = useState<'month' | 'term'>('month');
  const [month, setMonth] = useState<string | null>(null);
  const [sel, setSel] = useState<Day | null>(null);
  const sheet = useSheet<string>();
  const say = useSay();

  if (!h) {
    return (
      <>
        <Title eyebrow="Your diary" title={failed ? 'Cannot connect' : 'Your diary.'} />
        {failed && (
          <Buttons className="mt-5">
            <Button kind="quiet" tiny onClick={() => void reload()}>
              Try again
            </Button>
          </Buttons>
        )}
      </>
    );
  }

  const items = itemsOf(h, me);
  const shownMonth = month ?? monthOf(h.today);
  const day = sel ?? h.today;
  const mine = items.filter((i) => i.dot !== 'event' || i.sub.startsWith('Going'));
  const upcoming = mine.filter((i) => i.day >= h.today && i.dot !== 'cake' && i.dot !== 'away');
  const head =
    upcoming.length === 0
      ? 'Nothing coming up.'
      : upcoming.length === 1
        ? 'One thing coming up.'
        : `${upcoming.length} things coming up.`;
  const onDay = items.filter((i) => i.day === day);
  const current = h.events.find((e) => e.id === sheet.subject);
  const answers = new Map(h.rsvps.map((r) => [r.event_id, r.response]));
  /** Where she stands on an event, as the prototype's status at the end of the row. */
  const stand = (e: HouseEvent) =>
    answers.get(e.id) === 'yes' ? (
      <State tone="go">Going</State>
    ) : answers.get(e.id) === 'no' ? (
      <State>Not going</State>
    ) : (
      <State>Open</State>
    );
  const stripeOf = (i: Item) =>
    i.dot === 'cake'
      ? 'var(--color-red)'
      : i.dot === 'duty'
        ? me.corridor
          ? `var(--color-${me.corridor.colour})`
          : 'var(--color-yellow)'
        : i.dot === 'book'
          ? 'var(--color-ink)'
          : i.dot === 'away'
            ? 'var(--color-rule)'
            : answers.get(i.event!.id) === 'yes'
              ? 'var(--color-green)'
              : 'transparent';
  const eventDay = (e: HouseEvent) => dayIn(new Date(e.starts_at), h.zone);
  const programme = h.events
    .filter((e) => eventDay(e) >= h.today)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const months = [...new Set(programme.map((e) => monthOf(eventDay(e))))];
  const runsTo = (e: HouseEvent) => {
    const end = e.ends_at ? dayIn(new Date(e.ends_at), h.zone) : null;
    return end && end > eventDay(e) ? ` to ${niceDay(end).split(' ').slice(1).join(' ')}` : '';
  };
  const bookings = h.bookings
    .filter((b) => b.person_id === me.personId && b.on_date >= h.today)
    .sort((a, b) => (a.on_date + a.starts_at).localeCompare(b.on_date + b.starts_at));
  const takeAway = () => {
    const cal: CalItem[] = [];
    for (const i of upcoming) {
      if (i.event) {
        cal.push({
          uid: i.event.id,
          title: i.event.title,
          start: new Date(i.event.starts_at),
          end: i.event.ends_at ? new Date(i.event.ends_at) : null,
          location: i.event.location,
          details: i.event.details,
          day: i.event.all_day ? i.day : null,
        });
      } else if (/^\d\d:\d\d$/.test(i.at)) {
        cal.push({
          uid: i.key,
          title: i.title,
          start: wallTime(i.day, i.at, h.zone),
          location: 'Creston College',
        });
      }
    }
    downloadIcs('Creston Hub diary', cal);
  };
  // The programme as an email to herself: her own mail app opens with the dates already in it.
  const mailto = `mailto:?subject=${encodeURIComponent("Creston: what's on")}&body=${encodeURIComponent(
    programme
      .map((e) => [e.title, niceDay(eventDay(e)), when(e, h.zone), e.location].filter(Boolean).join(' - '))
      .join('\n'),
  )}`;
  return (
    <>
      <Title eyebrow="Your diary" title={head} lede="Your duties, bookings and events." />
      <div className="mt-gin">
        <Seg
          label="Diary"
          value={view}
          onChange={setView}
          options={[
            { value: 'month', label: 'My calendar' },
            { value: 'term', label: "What's on" },
          ]}
        />
      </div>
      {view === 'month' && (
        // A small month on the left and the chosen day beside it on a computer; on a phone the day
        // sits right under a compact month, so what is on shows without scrolling (11 Dec).
        <div className="mt-gin grid gap-x-6 desktop:grid-cols-[minmax(0,340px)_1fr]">
          <div>
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                aria-label="Earlier month"
                className="grid size-tap-sm place-items-center rounded-box border border-rule bg-paper text-body disabled:opacity-30"
                // The diary is read from this month on, so earlier months would only look empty.
                disabled={shownMonth <= monthOf(h.today)}
                onClick={() => setMonth(addMonths(shownMonth, -1))}
              >
                <Icon n="chevl" size={15} />
              </button>
              <span className="text-t3 font-semibold">
                {MONTHS[Number(shownMonth.slice(5, 7)) - 1]} {shownMonth.slice(0, 4)}
              </span>
              <button
                type="button"
                aria-label="Later month"
                className="grid size-tap-sm place-items-center rounded-box border border-rule bg-paper text-body"
                onClick={() => setMonth(addMonths(shownMonth, 1))}
              >
                <Icon n="chev" size={15} />
              </button>
            </div>
            <div className="mt-2 rounded-card border border-rule bg-paper px-2 py-[6px]">
              <div className="grid grid-cols-7">
                {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => (
                  <span key={i} aria-hidden className="py-1 text-center font-mono text-t6 text-mute">
                    {d}
                  </span>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-y-[2px]">
                {weeksOf(shownMonth).map((d, i) => {
                  if (!d) return <div key={`x${i}`} className="h-10" />;
                  const mineOn = mine.filter((x) => x.day === d);
                  const dots = KEY.map(([k]) => k).filter((k) => mineOn.some((x) => x.dot === k));
                  const away = mineOn.some((x) => x.dot === 'away');
                  const on = d === day;
                  return (
                    <button
                      key={d}
                      type="button"
                      data-day={d}
                      aria-pressed={on}
                      aria-label={longDate(d)}
                      onClick={() => setSel(d)}
                      style={away && !on ? { background: HATCH } : undefined}
                      className={`mx-auto flex h-10 w-10 flex-col items-center justify-center gap-[2px] rounded-chip font-mono text-t5 ${
                        on
                          ? 'bg-ink text-on-ink'
                          : d === h.today
                            ? 'bg-green-soft font-semibold text-green'
                            : 'text-body hover:bg-wash'
                      }`}
                    >
                      {Number(d.slice(8, 10))}
                      <span className="flex h-1 gap-[2px]">
                        {dots.map((k) => (
                          <i
                            key={k}
                            className="size-1 rounded-[2px]"
                            style={{ background: on ? 'var(--color-on-ink)' : DOT[k] }}
                          />
                        ))}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
            <div
              className="mt-2 flex justify-center gap-[14px] text-t5 text-mute"
              aria-label="What the dots mean"
            >
              {KEY.map(([k, words]) => (
                <span key={k} className="flex items-center gap-[5px]">
                  <i aria-hidden className="block size-[7px] rounded-[4px]" style={{ background: DOT[k] }} />
                  {words}
                </span>
              ))}
            </div>
          </div>
          <div className="desktop:-mt-[34px]">
            <Group title={day === h.today ? 'Today' : longDate(day)} label="On this day">
              {onDay.length === 0 ? (
                <Empty>Nothing on this day.</Empty>
              ) : (
                <Card>
                  {onDay.map((i) => (
                    <Row
                      key={i.key}
                      stripe={stripeOf(i)}
                      at={i.at}
                      title={i.title}
                      free={!!i.event}
                      subtitle={i.event ? (i.event.location ?? 'Tap to read it') : i.sub}
                      action={i.event ? stand(i.event) : undefined}
                      onClick={i.event ? () => sheet.show(i.event!.id) : undefined}
                    />
                  ))}
                </Card>
              )}
            </Group>
          </div>
        </div>
      )}
      {view === 'term' && (
        <>
          {programme.length === 0 && (
            <div className="mt-gin">
              <Empty>Nothing on the programme yet.</Empty>
            </div>
          )}
          {months.map((m) => (
            <Group
              key={m}
              title={`${MONTHS[Number(m.slice(5, 7)) - 1]}${m.slice(0, 4) === h.today.slice(0, 4) ? '' : ` ${m.slice(0, 4)}`}`}
            >
              <Card>
                {programme
                  .filter((e) => monthOf(eventDay(e)) === m)
                  .map((e) => (
                    <Row
                      key={e.id}
                      stripe={answers.get(e.id) === 'yes' ? 'var(--color-green)' : 'transparent'}
                      at={eventDay(e).slice(8)}
                      title={e.title}
                      free
                      subtitle={`${when(e, h.zone)}${runsTo(e)}`}
                      action={stand(e)}
                      onClick={() => sheet.show(e.id)}
                    />
                  ))}
              </Card>
            </Group>
          ))}
        </>
      )}
      <Group title="Booked by you">
        {bookings.length === 0 ? (
          <Empty>Nothing booked. Book a machine under House.</Empty>
        ) : (
          <Card>
            {bookings.map((b) => (
              <Row
                key={b.id}
                stripe="var(--color-ink)"
                at={b.starts_at.slice(0, 5)}
                title={b.machine === 'washer' ? 'Washer' : 'Dryer'}
                subtitle={niceDay(b.on_date)}
                chevron
                onClick={() => navigate('/house/laundry')}
              />
            ))}
          </Card>
        )}
      </Group>
      <Group title="Take it with you">
        <Card>
          <Row
            icon={<Icon n="dl" size={17} />}
            title="Add my diary to my calendar"
            subtitle="Everything coming up, in one file"
            onClick={() => {
              takeAway();
              say('Downloaded. Open it to add everything.');
            }}
          />
          <a
            href={mailto}
            className="flex min-h-row w-full items-center gap-[13px] border-b border-line px-[15px] py-[13px] text-left text-inherit no-underline last:border-b-0 hover:bg-wash"
          >
            <span aria-hidden className="flex min-w-12 flex-none self-center text-mute">
              <Icon n="mail" size={17} />
            </span>
            <span className="min-w-0 flex-1">
              <span data-row-title className="block truncate text-t3 font-semibold tracking-[-0.012em]">
                Email the programme to myself
              </span>
              <span data-row-subtitle className="mt-[3px] block truncate text-t4 leading-[1.45] text-mute">
                Opens your mail app
              </span>
            </span>
          </a>
        </Card>
      </Group>
      <Sheet open={sheet.open} title={current?.title ?? ''} onClose={sheet.close}>
        {current && <EventSheet client={client} me={me} h={h} e={current} run={run} busy={busy} />}
      </Sheet>
    </>
  );
}

function EventSheet({
  client,
  me,
  h,
  e,
  run,
  busy,
}: {
  client: SupabaseClient;
  me: Me;
  h: HouseData;
  e: HouseEvent;
  run: (w: () => Promise<unknown>, done?: string) => Promise<boolean>;
  busy: boolean;
}) {
  const answer = h.rsvps.find((r) => r.event_id === e.id)?.response;
  const day = dayIn(new Date(e.starts_at), h.zone);
  const past = day < h.today;
  // Google and Outlook open their own new event page, filled in, so nothing is downloaded.
  // Apple has no such page: the file opens straight in Calendar on an iPhone or iPad.
  const [pick, setPick] = useState(false);
  const open = (url: string) => void window.open(url, '_blank', 'noopener');
  const item: CalItem = {
    uid: e.id,
    title: e.title,
    start: new Date(e.starts_at),
    end: e.ends_at ? new Date(e.ends_at) : null,
    location: e.location,
    details: e.details,
    day: e.all_day ? day : null,
  };
  const say = (response: 'yes' | 'no') =>
    void run(
      async () => {
        const q = await client
          .from('rsvps')
          .upsert({ event_id: e.id, person_id: me.personId, response }, { onConflict: 'event_id,person_id' });
        if (q.error) throw q.error;
      },
      response === 'yes' ? 'You are going. It is in your diary.' : 'Noted: not going.',
    );
  const ask = e.organiser_id ? personOf(h, e.organiser_id) : undefined;
  const host = e.more_url ? new URL(e.more_url).hostname.replace(/^www\./, '') : '';
  const replyBy = e.reply_by && e.reply_by >= h.today ? e.reply_by : null;
  return (
    <>
      <p className="m-0 font-mono text-t5 text-mute">
        {[niceDay(day), when(e, h.zone), e.location].filter(Boolean).join(' · ')}
      </p>
      {e.details && (
        <p data-free className="mt-3 mb-0 text-t4 leading-[1.55] whitespace-pre-wrap text-body">
          {e.details}
        </p>
      )}
      {(e.more_url || replyBy || ask) && (
        <div className="mt-4">
          <Card>
            {e.more_url && (
              <Row
                icon={<Icon n="link" size={16} />}
                title={e.more_label ?? 'More information'}
                subtitle={host}
                chevron
                onClick={() => void window.open(e.more_url!, '_blank', 'noopener')}
              />
            )}
            {replyBy && <Row icon={<Icon n="clock" size={16} />} title="Reply by" meta={niceDay(replyBy)} />}
            {ask && <Row icon={<Icon n="people" size={16} />} title="Who to ask" meta={ask.full_name} />}
          </Card>
        </div>
      )}
      {me.personId && !past && (
        <Buttons className="mt-[18px]">
          <Button
            kind={answer === 'yes' ? 'primary' : 'quiet'}
            aria-pressed={answer === 'yes'}
            disabled={busy}
            onClick={() => say('yes')}
          >
            I'm going
          </Button>
          <Button
            kind={answer === 'no' ? 'primary' : 'quiet'}
            aria-pressed={answer === 'no'}
            disabled={busy}
            onClick={() => say('no')}
          >
            Not going
          </Button>
        </Buttons>
      )}
      <Buttons className="mt-3">
        <Button kind="ghost" tiny aria-expanded={pick} onClick={() => setPick(!pick)}>
          Add to my calendar
        </Button>
      </Buttons>
      {pick && (
        <div role="group" aria-label="Which calendar?" className="mt-2 flex flex-col gap-2">
          {[
            { label: 'Google Calendar', go: () => open(googleLink(item)) },
            { label: 'Outlook, university or work', go: () => open(outlookLink(item, 'office')) },
            { label: 'Outlook.com', go: () => open(outlookLink(item, 'live')) },
            { label: 'Apple Calendar or other', go: () => downloadIcs(fileName(e.title), [item]) },
          ].map((c) => (
            <Button key={c.label} kind="quiet" className="justify-start" onClick={c.go}>
              {c.label}
            </Button>
          ))}
        </div>
      )}
    </>
  );
}
