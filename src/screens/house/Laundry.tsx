import { useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Button, Chip, Empty, Seg } from '../../components/Controls.tsx';
import { Confirm } from '../../components/Confirm.tsx';
import { navigate } from '../../shell/route.ts';
import { Card, Row } from '../../components/Row.tsx';
import { Group } from '../../components/Group.tsx';
import { clockWords, niceDay } from '../../lib/dates.ts';
import { addDays, type Day } from '../../lib/meals.ts';
import { called, personOf, slotsFor, toMin, toTime, type Booking, type HouseData } from './houseData.ts';

/* Laundry (003 §5 [C]): washer and dryer, half hour slots between the opening hours in settings,
   up to three in a row. Tap where to start, tap again where to finish, then confirm; nothing is
   held until then. Everyone sees who has a machine, by first name (P2). The database checks every
   limit again. */

const MAX_RUN = 3;
const MACHINES = [
  { value: 'washer' as const, label: 'Washer' },
  { value: 'dryer' as const, label: 'Dryer' },
];

export function Laundry({
  client,
  h,
  personId,
  now,
  busy,
  run,
}: {
  client: SupabaseClient;
  h: HouseData;
  personId: string;
  now: Date;
  busy: boolean;
  run: (w: () => Promise<unknown>, done?: string) => Promise<boolean>;
}) {
  const opens =
    typeof h.settings['laundry.opens'] === 'string' ? (h.settings['laundry.opens'] as string) : null;
  const closes =
    typeof h.settings['laundry.closes'] === 'string' ? (h.settings['laundry.closes'] as string) : null;
  const ahead =
    typeof h.settings['laundry.max_days_ahead'] === 'number'
      ? (h.settings['laundry.max_days_ahead'] as number)
      : 0;
  const [machine, setMachine] = useState<'washer' | 'dryer'>('washer');
  const [picked, setDay] = useState<Day | null>(null);
  const [start, setStart] = useState<string | null>(null);
  const [giveUp, setGiveUp] = useState<Booking | null>(null);
  const [n, setN] = useState(0);
  const mine = h.bookings
    .filter((b) => b.person_id === personId)
    .sort((a, b) => (a.on_date + a.starts_at).localeCompare(b.on_date + b.starts_at));

  if (!opens || !closes) {
    return (
      <p className="mt-gin text-t4 text-mute">
        The laundry cannot be booked at the moment. Ask housekeeping.
      </p>
    );
  }
  const slots = slotsFor(opens.slice(0, 5), closes.slice(0, 5));
  const nowMin =
    Number(
      new Intl.DateTimeFormat('en-AU', { timeZone: h.zone, hour: 'numeric', hourCycle: 'h23' }).format(now),
    ) *
      60 +
    Number(new Intl.DateTimeFormat('en-AU', { timeZone: h.zone, minute: 'numeric' }).format(now));
  // Late in the evening every slot today has gone: open on tomorrow rather than a wall of "gone".
  const lastStart = slots.length > 0 ? toMin(slots[slots.length - 1]!) : 0;
  const day: Day = picked ?? (nowMin > lastStart && ahead > 0 ? addDays(h.today, 1) : h.today);
  const takenBy = (t: string): Booking | undefined =>
    h.bookings.find(
      (b) =>
        b.machine === machine &&
        b.on_date === day &&
        toMin(b.starts_at) <= toMin(t) &&
        toMin(t) < toMin(b.ends_at),
    );
  const past = (t: string) => day === h.today && toMin(t) < nowMin;
  const idx = (t: string) => slots.indexOf(t);
  const free = (t: string) => !takenBy(t) && !past(t);
  const runFree = (from: string, k: number) =>
    slots.slice(idx(from), idx(from) + k).length === k && slots.slice(idx(from), idx(from) + k).every(free);
  const inSel = (t: string) => start !== null && idx(t) >= idx(start) && idx(t) < idx(start) + n;
  const reset = () => {
    setStart(null);
    setN(0);
  };
  const tap = (t: string) => {
    if (start === null) {
      setStart(t);
      setN(1);
      return;
    }
    const d = idx(t) - idx(start);
    if (d === 0) return reset();
    if (d > 0 && d < MAX_RUN && runFree(start, d + 1)) return setN(d + 1);
    setStart(t);
    setN(1);
  };
  const end = start ? toTime(toMin(start) + 30 * n) : null;
  const days = Array.from({ length: ahead + 1 }, (_, i) => addDays(h.today, i));

  const machineName = (m: string) => (m === 'washer' ? 'Washer' : 'Dryer');

  return (
    <>
      <Group title="Book a machine">
        <p className="m-0 mb-3 py-[2px] text-t4 text-mute">
          Half hour slots, up to an hour and a half in one go. Tap when you want to start, tap again where you
          want to finish, then confirm. Nothing is held until you do.
        </p>
        <Seg label="Machine" value={machine} onChange={(m) => (setMachine(m), reset())} options={MACHINES} />
        <div className="mt-3 mb-[14px] flex flex-wrap gap-[6px]" role="group" aria-label="Day">
          {days.map((d) => (
            <Chip key={d} on={day === d} onClick={() => (setDay(d), reset())}>
              {niceDay(d)}
            </Chip>
          ))}
        </div>
        <div
          className="grid grid-cols-[repeat(auto-fill,minmax(84px,1fr))] gap-[6px]"
          role="group"
          aria-label="Slots"
        >
          {slots.map((t) => {
            const who = takenBy(t);
            const isMine = who?.person_id === personId;
            const sel = inSel(t);
            const gone = past(t);
            const word = isMine
              ? 'yours'
              : who
                ? called(personOf(h, who.person_id))
                : gone
                  ? 'gone'
                  : sel
                    ? idx(t) === idx(start!)
                      ? 'start'
                      : '\u00a0'
                    : 'free';
            return (
              <button
                key={t}
                type="button"
                aria-pressed={sel || isMine}
                aria-label={`${t}, ${isMine ? 'yours' : who ? `taken by ${called(personOf(h, who.person_id))}` : gone ? 'gone' : 'free'}`}
                disabled={!!who || gone}
                onClick={() => tap(t)}
                className={`min-h-[50px] rounded-control border p-2 text-left text-t4 font-semibold disabled:cursor-default ${
                  sel || isMine
                    ? 'border-ink bg-ink text-on-ink'
                    : who || gone
                      ? 'border-rule bg-paper opacity-45'
                      : 'border-rule bg-paper'
                }`}
              >
                {t}
                <em
                  className={`mt-[2px] block font-mono text-t5 font-normal not-italic ${
                    sel || isMine ? 'text-on-ink/70' : 'text-mute'
                  }`}
                >
                  {word}
                </em>
              </button>
            );
          })}
        </div>
        {start && end && (
          <div className="mt-[14px] flex items-center justify-between gap-[10px] rounded-banner border border-rule bg-wash px-[15px] py-[11px] text-t4 text-body">
            <span>
              <b>
                {machineName(machine)}, {niceDay(day)}, {clockWords(start)} to {clockWords(end)}.
              </b>{' '}
              {n < MAX_RUN ? 'Tap a later slot to make it longer. ' : ''}It will show on Today and in your
              diary.
            </span>
            <Button
              tiny
              className="w-act min-w-act flex-none"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const q = await client
                    .from('laundry_bookings')
                    .insert({ person_id: personId, machine, on_date: day, starts_at: start, ends_at: end });
                  if (q.error) throw q.error;
                }, 'Booked. It is in your diary and on Today.').then((ok) => ok && reset())
              }
            >
              Confirm
            </Button>
          </div>
        )}
      </Group>
      <Group
        title="Your bookings"
        action={mine.length > 0 ? 'See them in your diary' : undefined}
        onAction={() => navigate('/diary')}
      >
        {mine.length === 0 ? (
          <Empty>You have not booked a machine.</Empty>
        ) : (
          <Card>
            {mine.map((b) => (
              <Row
                key={b.id}
                at={b.starts_at.slice(0, 5)}
                title={`${machineName(b.machine)}, ${niceDay(b.on_date)}`}
                subtitle={`Until ${clockWords(b.ends_at.slice(0, 5))}. Also on Today that morning.`}
                action={
                  <Button kind="quiet" tiny disabled={busy} onClick={() => setGiveUp(b)}>
                    Cancel
                  </Button>
                }
              />
            ))}
          </Card>
        )}
      </Group>
      <Confirm
        open={!!giveUp}
        title="Give up this slot?"
        label="Give it up"
        busy={busy}
        onClose={() => setGiveUp(null)}
        onYes={() => {
          const b = giveUp;
          if (!b) return;
          void run(async () => {
            const q = await client.from('laundry_bookings').delete().eq('id', b.id);
            if (q.error) throw q.error;
          }, 'Released. Anyone can take it now.').then(() => setGiveUp(null));
        }}
      >
        {giveUp
          ? `Your ${niceDay(giveUp.on_date)} ${giveUp.starts_at.slice(0, 5)} booking will be released and anyone can take it.`
          : ''}
      </Confirm>
    </>
  );
}
