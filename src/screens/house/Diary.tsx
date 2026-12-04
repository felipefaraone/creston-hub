import { useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ScreenProps } from '../registry.ts';
import type { Me } from '../../auth/me.ts';
import { Button, Buttons, Seg, Title } from '../../components/Controls.tsx';
import { Card, Row } from '../../components/Row.tsx';
import { Group } from '../../components/Group.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { useSheet } from '../../components/useSheet.ts';
import { Icon } from '../../components/Icon.tsx';
import { addMonths, clockWords, longDate, MONTHS, monthCells, monthOf, niceDay } from '../../lib/dates.ts';
import { dayIn, wallTime, type Day } from '../../lib/meals.ts';
import { downloadIcs, type CalItem } from '../../lib/ics.ts';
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

/* Resident Diary (prototype `Events`): everything of hers that has a time on it (duties, laundry,
   events she is going to, away days, birthdays) on a month calendar, and the whole programme.
   Answers to events are hers alone to give. "Add my diary to my calendar" builds a file on the
   phone; nothing is published from the server. */

type Item = {
  key: string;
  day: Day;
  at: string;
  title: string;
  sub: string;
  dot: 'duty' | 'book' | 'event' | 'cake' | 'away';
  event?: HouseEvent;
};

const DOT: Record<Item['dot'], string> = {
  duty: 'bg-green',
  book: 'bg-ink',
  event: 'bg-blue',
  cake: 'bg-cake',
  away: 'bg-faint',
};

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
      dot: t?.key === 'cake' ? 'cake' : 'duty',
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
      at: 'Cake',
      title: `${p.full_name}'s birthday`,
      sub: cake ? `${called(personOf(h, cake.person_id))} has the cake` : 'Nobody is on the cake yet',
      dot: 'cake',
    });
  }
  for (const a of h.away) {
    for (let d = a.starts_on; d <= a.ends_on; d = nextDay(d)) {
      out.push({
        key: `w${d}`,
        day: d,
        at: 'All day',
        title: 'Away',
        sub: 'Your meals are out of the kitchen count',
        dot: 'away',
      });
    }
  }
  return out.sort((a, b) => (a.day + a.at).localeCompare(b.day + b.at));
}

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
      ? 'Nothing in your diary yet.'
      : upcoming.length === 1
        ? 'One thing in your diary.'
        : `${upcoming.length} things in your diary.`;
  const onDay = items.filter((i) => i.day === day);
  const current = h.events.find((e) => e.id === sheet.subject);
  const going = new Set(h.rsvps.filter((r) => r.response === 'yes').map((r) => r.event_id));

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
    downloadIcs('creston-my-diary', cal);
  };

  return (
    <>
      <Title
        eyebrow="Your diary"
        title={head}
        lede="Everything of yours that has a time on it, and the whole programme."
      />
      <div className="mt-gin">
        <Seg
          label="Diary"
          value={view}
          onChange={setView}
          options={[
            { value: 'month', label: 'By month' },
            { value: 'term', label: 'The whole programme' },
          ]}
        />
      </div>

      {view === 'month' && (
        <>
          <div className="mt-gin flex items-center justify-between gap-2">
            <button
              type="button"
              aria-label="Earlier month"
              className="grid size-tap place-items-center rounded-box border border-rule bg-paper text-body disabled:opacity-30"
              // The diary is read from this month on, so earlier months would only look empty.
              disabled={shownMonth <= monthOf(h.today)}
              onClick={() => setMonth(addMonths(shownMonth, -1))}
            >
              <Icon n="chevl" />
            </button>
            <span className="text-t3 font-semibold">
              {MONTHS[Number(shownMonth.slice(5, 7)) - 1]} {shownMonth.slice(0, 4)}
            </span>
            <button
              type="button"
              aria-label="Later month"
              className="grid size-tap place-items-center rounded-box border border-rule bg-paper text-body"
              onClick={() => setMonth(addMonths(shownMonth, 1))}
            >
              <Icon n="chev" />
            </button>
          </div>
          <div className="mt-2 grid grid-cols-7 gap-[3px] rounded-card border border-rule bg-paper p-3">
            {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => (
              <div key={i} aria-hidden className="py-[5px] text-center font-mono text-t6 text-mute">
                {d}
              </div>
            ))}
            {monthCells(shownMonth).map((d, i) => {
              if (!d) return <div key={`x${i}`} className="h-[46px]" />;
              const dots = [...new Set(mine.filter((x) => x.day === d).map((x) => x.dot))];
              return (
                <button
                  key={d}
                  type="button"
                  data-day={d}
                  aria-pressed={d === day}
                  aria-label={longDate(d)}
                  onClick={() => setSel(d)}
                  className={`flex h-[46px] flex-col items-center justify-center gap-[3px] rounded-chip font-mono text-t4 ${
                    d === day
                      ? 'bg-ink text-on-ink'
                      : d === h.today
                        ? 'bg-green-soft font-semibold text-green'
                        : 'text-body hover:bg-wash'
                  }`}
                >
                  {Number(d.slice(8, 10))}
                  <span className="flex h-[5px] gap-[2px]">
                    {dots.slice(0, 3).map((k) => (
                      <i key={k} className={`size-[5px] rounded-full ${DOT[k]}`} />
                    ))}
                  </span>
                </button>
              );
            })}
          </div>
          <Group title="On this day">
            {onDay.length === 0 ? (
              <p className="m-0 text-t4 text-mute">Nothing on {longDate(day)}.</p>
            ) : (
              <Card>
                {onDay.map((i) => (
                  <Row
                    key={i.key}
                    at={i.at}
                    title={i.title}
                    subtitle={i.sub}
                    chevron={!!i.event}
                    onClick={i.event ? () => sheet.show(i.event!.id) : undefined}
                  />
                ))}
              </Card>
            )}
          </Group>
        </>
      )}

      {view === 'term' && (
        <Group title="What is on">
          {h.events.filter((e) => dayIn(new Date(e.starts_at), h.zone) >= h.today).length === 0 ? (
            <p className="m-0 text-t4 text-mute">Nothing on the programme yet.</p>
          ) : (
            <Card>
              {h.events
                .filter((e) => dayIn(new Date(e.starts_at), h.zone) >= h.today)
                .map((e) => (
                  <Row
                    key={e.id}
                    at={niceDay(dayIn(new Date(e.starts_at), h.zone))
                      .split(' ')
                      .slice(1)
                      .join(' ')}
                    title={e.title}
                    subtitle={[when(e, h.zone), e.location].filter(Boolean).join(' · ')}
                    meta={going.has(e.id) ? 'going' : undefined}
                    onClick={() => sheet.show(e.id)}
                  />
                ))}
            </Card>
          )}
        </Group>
      )}

      <Group title="Take it with you">
        <Card>
          <Row
            title="Add my diary to my calendar"
            subtitle="Duties, bookings and events, as a file for iPhone, Google or Outlook."
            chevron
            onClick={takeAway}
          />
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
  const say = (response: 'yes' | 'no') =>
    void run(
      async () => {
        const q = await client
          .from('rsvps')
          .upsert({ event_id: e.id, person_id: me.personId, response }, { onConflict: 'event_id,person_id' });
        if (q.error) throw q.error;
      },
      response === 'yes' ? 'You are going. It is in your diary.' : 'Noted, you are not going.',
    );
  return (
    <>
      <p className="m-0 font-mono text-t5 text-mute">
        {[longDate(day), when(e, h.zone), e.location].filter(Boolean).join(' · ')}
      </p>
      {e.details && (
        <p className="mt-3 mb-0 text-t4 leading-[1.55] whitespace-pre-wrap text-body">{e.details}</p>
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
        <Button
          kind="ghost"
          tiny
          onClick={() =>
            downloadIcs(`creston-${e.id.slice(0, 8)}`, [
              {
                uid: e.id,
                title: e.title,
                start: new Date(e.starts_at),
                end: e.ends_at ? new Date(e.ends_at) : null,
                location: e.location,
                details: e.details,
                day: e.all_day ? day : null,
              },
            ])
          }
        >
          Add to my calendar
        </Button>
      </Buttons>
    </>
  );
}
