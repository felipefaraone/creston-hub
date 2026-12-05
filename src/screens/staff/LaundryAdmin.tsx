import { LoadFailed } from '../../components/Loading.tsx';
import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Empty } from '../../components/Controls.tsx';
import { Card, Row } from '../../components/Row.tsx';
import { Group } from '../../components/Group.tsx';
import { Confirm } from '../../components/Confirm.tsx';
import { clockWords, niceDay } from '../../lib/dates.ts';
import { useRun } from '../resident/useRun.ts';
import { fullName, houseRefusal, personOf, useHouse } from '../duties/data.ts';

/* Laundry for housekeeping (003 §5 [C]: "Housekeeping can free a slot"). Every booking from today
   on, by day; freeing one asks first, because it takes a machine from a resident. She is not told
   by the app (no notification kind for it, doc 16), so the confirm says so. */

type Booking = {
  id: string;
  person_id: string;
  machine: 'washer' | 'dryer';
  on_date: string;
  starts_at: string;
  ends_at: string;
};

async function fetchBookings(client: SupabaseClient, today: string): Promise<Booking[] | null> {
  const q = await client
    .from('laundry_bookings')
    .select('id, person_id, machine, on_date, starts_at, ends_at')
    .gte('on_date', today)
    .order('on_date')
    .order('starts_at');
  return q.error ? null : ((q.data ?? []) as Booking[]);
}

export function LaundryAdmin({
  client,
  canFree = true,
}: {
  client: SupabaseClient;
  /** Housekeeping frees slots (003 §5); the office reads the same list without the button. */
  canFree?: boolean;
}) {
  const { data: h, failed: houseFailed, reload: reloadHouse } = useHouse(client, { days: 1 });
  const [bookings, setBookings] = useState<Booking[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [freeing, setFreeing] = useState<Booking | null>(null);
  const today = h?.today;
  useEffect(() => {
    if (!today) return;
    let live = true;
    void fetchBookings(client, today).then((d) => {
      if (!live) return;
      if (d) setBookings(d);
      setFailed(!d);
    });
    return () => {
      live = false;
    };
  }, [client, today]);
  const reload = useCallback(async () => {
    const d = today ? await fetchBookings(client, today) : null;
    if (d) setBookings(d);
    setFailed(!d);
    return (await reloadHouse()) && !!d;
  }, [client, today, reloadHouse]);
  const { run, busy } = useRun(reload, houseRefusal);
  if (!h || !bookings) return failed || houseFailed ? <LoadFailed reload={reload} /> : null;
  const days = [...new Set(bookings.map((b) => b.on_date))];
  const who = (b: Booking) => fullName(personOf(h, b.person_id));
  return (
    <>
      {days.length === 0 && (
        <div className="mt-gin">
          <Empty>Nobody has booked a machine.</Empty>
        </div>
      )}
      {days.map((d) => (
        <Group key={d} title={d === h.today ? 'Today' : niceDay(d)}>
          <Card>
            {bookings
              .filter((b) => b.on_date === d)
              .map((b) => (
                <Row
                  key={b.id}
                  at={b.starts_at.slice(0, 5)}
                  title={`${b.machine === 'washer' ? 'Washer' : 'Dryer'}, ${who(b)}`}
                  subtitle={`Until ${clockWords(b.ends_at.slice(0, 5))}.`}
                  action={
                    !canFree ? undefined : (
                      <button
                        type="button"
                        disabled={busy}
                        aria-label={`Free the ${b.machine} slot of ${who(b)}`}
                        onClick={() => setFreeing(b)}
                        className="inline-flex min-h-tap-sm w-[124px] items-center justify-center rounded-control border border-rule bg-paper px-[13px] text-t4 font-semibold text-body disabled:opacity-50"
                      >
                        Free it
                      </button>
                    )
                  }
                />
              ))}
          </Card>
        </Group>
      ))}
      <Confirm
        open={!!freeing}
        title="Free this slot?"
        label="Free it"
        busy={busy}
        onClose={() => setFreeing(null)}
        onYes={() => {
          const b = freeing;
          if (!b) return;
          void run(async () => {
            const q = await client.from('laundry_bookings').delete().eq('id', b.id);
            if (q.error) throw q.error;
          }, 'Freed. Anyone can book it now.').then(() => setFreeing(null));
        }}
      >
        {freeing
          ? `${who(freeing)} loses the ${freeing.machine} on ${niceDay(freeing.on_date)} at ${clockWords(
              freeing.starts_at.slice(0, 5),
            )}. The app does not tell her, so let her know.`
          : ''}
      </Confirm>
    </>
  );
}
