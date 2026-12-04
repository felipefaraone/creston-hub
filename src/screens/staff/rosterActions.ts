import type { SupabaseClient } from '@supabase/supabase-js';
import { addDays, type Day } from '../../lib/meals.ts';
import { DUTY_COLUMNS, type Duty, type DutyType } from '../duties/data.ts';

/* Roster writes. The database decides who may write which roster (doc 15 part 2). */

const must = (q: { error: unknown }) => {
  if (q.error) throw q.error;
};

const plus = (time: string, minutes: number) => {
  const [h, m] = time.split(':').map(Number) as [number, number];
  const t = h * 60 + m + minutes;
  return t >= 24 * 60
    ? null
    : `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};

/** A draft duty: nobody is told until the week is published. */
export async function putOn(
  client: SupabaseClient,
  type: DutyType,
  day: Day,
  personId: string,
  start: string | null,
  lengthMin?: number,
) {
  must(
    await client.from('assignments').insert({
      duty_type_id: type.id,
      person_id: personId,
      on_date: day,
      starts_at: start,
      ends_at: start && lengthMin ? plus(start, lengthMin) : null,
      published_at: null,
    }),
  );
}

export async function takeOff(client: SupabaseClient, duty: Pick<Duty, 'id'>) {
  must(await client.from('assignments').delete().eq('id', duty.id));
}

/** One write for the whole week, so each person is told once (migration 17). */
export async function publish(client: SupabaseClient, drafts: Pick<Duty, 'id'>[]) {
  if (drafts.length === 0) return;
  must(
    await client
      .from('assignments')
      .update({ published_at: new Date().toISOString() })
      .in(
        'id',
        drafts.map((d) => d.id),
      ),
  );
}

/** The week's duties a week later, as drafts. A duty already there is left alone. */
export async function copyWeek(client: SupabaseClient, duties: Duty[]) {
  if (duties.length === 0) return;
  const first = duties.reduce((a, d) => (d.on_date < a ? d.on_date : a), duties[0]!.on_date);
  const q = await client
    .from('assignments')
    .select(DUTY_COLUMNS)
    .gte('on_date', addDays(first, 7))
    .lte('on_date', addDays(first, 14));
  must(q);
  const there = q.data as Duty[];
  const key = (d: Pick<Duty, 'duty_type_id' | 'person_id' | 'on_date' | 'starts_at'>) =>
    [d.duty_type_id, d.person_id, d.on_date, (d.starts_at ?? '').slice(0, 5)].join('|');
  const have = new Set(there.map(key));
  const rows = duties
    .map((d) => ({
      duty_type_id: d.duty_type_id,
      person_id: d.person_id,
      on_date: addDays(d.on_date, 7),
      starts_at: d.starts_at,
      ends_at: d.ends_at,
      published_at: null,
    }))
    .filter((d) => !have.has(key(d)));
  if (rows.length) must(await client.from('assignments').insert(rows));
}
