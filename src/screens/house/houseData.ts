import { useFreshDay } from '../../lib/useFreshDay.ts';
import { plainName } from '../../auth/me.ts';
import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { addDays, dayIn, type Day } from '../../lib/meals.ts';

/* The house for residents (M4): people and roles, guides and settling in, laundry, birthdays and
   cakes, notices and events. Read flat under the access rules and joined here. */

export type Person = {
  id: string;
  full_name: string;
  nickname: string | null;
  active: boolean;
  corridor_id: string | null;
  birthday_day: number | null;
  birthday_month: number | null;
  photo_path?: string | null;
};
export type Account = { id: string; kind: string; person_id: string | null };
export type Corridor = { id: string; name: string; colour: 'yellow' | 'red' | 'blue' };
export type Role = { id: string; key: string; label: string };
export type PersonRole = { person_id: string; role_id: string };
export type Guide = {
  id: string;
  slug: string;
  title: string;
  body_md: string;
  category: string | null;
  review_due_on: Day;
  settling_task: boolean;
  sort: number;
  updated_at: string;
};
export type Tick = { guide_id: string; person_id: string };
export type Booking = {
  id: string;
  person_id: string;
  machine: 'washer' | 'dryer';
  on_date: Day;
  starts_at: string;
  ends_at: string;
};
export type Notice = {
  id: string;
  title: string;
  body: string;
  important: boolean;
  published_at: string;
  expires_at: string;
  created_by: string | null;
};
export type HouseEvent = {
  id: string;
  title: string;
  details: string | null;
  location: string | null;
  starts_at: string;
  ends_at: string | null;
  /** From Google Calendar only (M5): a whole day, no clock time. */
  all_day?: boolean;
  rsvp_required: boolean;
  source: string;
  created_by: string | null;
  /** A page elsewhere to book, pay or read more; nothing is paid in the app (change record 007). */
  more_url?: string | null;
  more_label?: string | null;
  reply_by?: string | null;
  /** Who to ask about it. */
  organiser_id?: string | null;
};
/** Someone's email and mobile, shown only because she chose to share them. */
export type SharedContact = { person_id: string; email: string | null; mobile: string | null };
export type Rsvp = { event_id: string; person_id: string; response: 'yes' | 'no' };
export type Assignment = {
  id: string;
  duty_type_id: string;
  person_id: string;
  on_date: Day;
  starts_at: string | null;
  ends_at: string | null;
  about_person_id: string | null;
  published_at: string | null;
  created_by?: string | null;
};
export type DutyType = { id: string; key: string; name: string };
export type Chore = { person_id: string; title: string; starts_on: Day; ends_on: Day };

export type HouseData = {
  today: Day;
  zone: string;
  settings: Record<string, unknown>;
  people: Person[];
  accounts: Account[];
  corridors: Corridor[];
  roles: Role[];
  personRoles: PersonRole[];
  guides: Guide[];
  ticks: Tick[];
  bookings: Booking[];
  notices: Notice[];
  reads: string[];
  events: HouseEvent[];
  rsvps: Rsvp[];
  assignments: Assignment[];
  types: DutyType[];
  chores: Chore[];
  away: { starts_on: Day; ends_on: Day }[];
  contacts: SharedContact[];
};

const ok = <T>(q: { data: unknown; error: unknown }): T => {
  if (q.error) throw q.error;
  return q.data as T;
};

const KEYS = [
  'college.timezone',
  'laundry.opens',
  'laundry.closes',
  'laundry.max_days_ahead',
  'laundry.max_future_bookings',
  'night_phone.number',
];

export async function loadHouseData(client: SupabaseClient, personId: string | null): Promise<HouseData> {
  const sq = await client.from('settings').select('key, value').in('key', KEYS);
  const settings = Object.fromEntries(ok<{ key: string; value: unknown }[]>(sq).map((r) => [r.key, r.value]));
  const zone =
    typeof settings['college.timezone'] === 'string' ? settings['college.timezone'] : 'Australia/Sydney';
  const today = dayIn(new Date(), zone);
  const monthStart = `${today.slice(0, 7)}-01`;
  const own = personId ?? '00000000-0000-0000-0000-000000000000';
  const [
    people,
    accounts,
    corridors,
    roles,
    personRoles,
    guides,
    ticks,
    bookings,
    notices,
    reads,
    events,
    rsvps,
    assignments,
    types,
    chores,
    away,
    contacts,
  ] = await Promise.all([
    client
      .from('people')
      .select('id, full_name, nickname, active, corridor_id, birthday_day, birthday_month, photo_path'),
    client.from('accounts').select('id, kind, person_id'),
    client.from('corridors').select('id, name, colour'),
    client.from('roles').select('id, key, label'),
    client.from('person_roles').select('person_id, role_id'),
    client
      .from('guides')
      .select('id, slug, title, body_md, category, review_due_on, settling_task, sort, updated_at')
      .order('sort'),
    client.from('guide_ticks').select('guide_id, person_id').eq('person_id', own),
    client
      .from('laundry_bookings')
      .select('id, person_id, machine, on_date, starts_at, ends_at')
      .gte('on_date', today)
      .lte('on_date', addDays(today, 31))
      .order('on_date'),
    client
      .from('notices')
      .select('id, title, body, important, published_at, expires_at, created_by')
      .order('published_at', { ascending: false }),
    client.from('notice_reads').select('notice_id'),
    client
      .from('events')
      .select(
        'id, title, details, location, starts_at, ends_at, all_day, rsvp_required, source, created_by, more_url, more_label, reply_by, organiser_id',
      )
      .gte('starts_at', `${addDays(monthStart, -7)}T00:00:00Z`)
      .order('starts_at'),
    client.from('rsvps').select('event_id, person_id, response').eq('person_id', own),
    client
      .from('assignments')
      .select(
        'id, duty_type_id, person_id, on_date, starts_at, ends_at, about_person_id, published_at, created_by',
      )
      .gte('on_date', monthStart)
      .lte('on_date', addDays(today, 400)),
    client.from('duty_types').select('id, key, name'),
    client.from('chores').select('person_id, title, starts_on, ends_on').gte('ends_on', today),
    client.from('absences').select('starts_on, ends_on').eq('person_id', own).gte('ends_on', monthStart),
    // Email and mobile of people who chose to share them (change record 007). Never in the way:
    // if it fails, the house shows no contacts rather than no screen.
    Promise.resolve(client.rpc('house_contacts')).then(
      (q) => (q.error ? [] : ((q.data ?? []) as SharedContact[])),
      () => [] as SharedContact[],
    ),
  ]);
  const now = Date.now();
  return {
    today,
    zone,
    settings,
    people: ok(people),
    accounts: ok(accounts),
    corridors: ok(corridors),
    roles: ok(roles),
    personRoles: ok(personRoles),
    guides: ok(guides),
    ticks: ok(ticks),
    bookings: ok(bookings),
    // Live notices only, even if a publisher's rule would show more (principle 5).
    notices: ok<Notice[]>(notices).filter(
      (n) => Date.parse(n.published_at) <= now && Date.parse(n.expires_at) > now,
    ),
    reads: ok<{ notice_id: string }[]>(reads).map((r) => r.notice_id),
    events: ok(events),
    rsvps: ok(rsvps),
    assignments: ok(assignments),
    types: ok(types),
    chores: ok(chores),
    away: ok(away),
    contacts,
  };
}

export function useHouseData(client: SupabaseClient, personId: string | null) {
  const [data, setData] = useState<HouseData | null>(null);
  const [failed, setFailed] = useState(false);
  const reload = useCallback(async (): Promise<boolean> => {
    try {
      setData(await loadHouseData(client, personId));
      setFailed(false);
      return true;
    } catch {
      setFailed(true);
      return false;
    }
  }, [client, personId]);
  useEffect(() => {
    let live = true;
    loadHouseData(client, personId).then(
      (d) => {
        if (!live) return;
        setData(d);
        setFailed(false);
      },
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [client, personId]);
  useFreshDay(data?.today, data?.zone, reload);
  return { data, failed, reload };
}

// ---- helpers ------------------------------------------------------------------------------

export const personOf = (h: Pick<HouseData, 'people'>, id: string | null | undefined) =>
  id ? h.people.find((p) => p.id === id) : undefined;

export function called(p: Person | undefined): string {
  if (!p) return 'Someone';
  return p.nickname?.trim() || plainName(p.full_name).split(' ')[0] || p.full_name;
}

export function rolesOf(h: HouseData, personId: string): Role[] {
  return h.personRoles
    .filter((r) => r.person_id === personId)
    .map((r) => h.roles.find((x) => x.id === r.role_id))
    .filter((r): r is Role => !!r);
}

export function holders(h: HouseData, roleKey: string): Person[] {
  const role = h.roles.find((r) => r.key === roleKey);
  if (!role) return [];
  return h.personRoles
    .filter((r) => r.role_id === role.id)
    .map((r) => personOf(h, r.person_id))
    .filter((p): p is Person => !!p?.active);
}

/** Next birthday from today; 29 February falls on 28 February in a year without it. */
export function nextBirthday(p: Pick<Person, 'birthday_day' | 'birthday_month'>, today: Day): Day | null {
  if (!p.birthday_day || !p.birthday_month) return null;
  const y = Number(today.slice(0, 4));
  for (const year of [y, y + 1]) {
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    const d = p.birthday_month === 2 && p.birthday_day === 29 && !leap ? 28 : p.birthday_day;
    const day = `${year}-${String(p.birthday_month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    if (day >= today) return day;
  }
  return null;
}

export function cakeFor(h: HouseData, personId: string, on: Day): Assignment | undefined {
  const cake = h.types.find((t) => t.key === 'cake');
  return h.assignments.find(
    (a) => a.duty_type_id === cake?.id && a.about_person_id === personId && a.on_date === on,
  );
}

export function houseRefusal(error: unknown): string {
  const e = (error ?? {}) as { message?: string; code?: string };
  const m = e.message ?? '';
  const known = [
    'Someone already has that cake',
    'Someone else does your cake',
    'Her birthday is not on file',
    'She is no longer in the house',
    'That is not a cake you can give up',
    'Cakes are for residents',
    'That slot has already started',
  ];
  const hit = known.find((k) => m.includes(k));
  if (hit) return `${hit}.`;
  if (/Laundry is open from|can be booked up to|You can hold at most/.test(m))
    return `${m.replace(/\.$/, '')}.`;
  if (e.code === '23P01') return 'Someone has just taken that machine at that time.';
  if (/Failed to fetch|NetworkError|Load failed|network/i.test(m) || !e.code) {
    return 'Could not save. Check your internet and try again.';
  }
  return 'That could not be saved. Please try again.';
}

export const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
export const toTime = (m: number) =>
  `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** Half hour laundry slots from opening until the last one that ends by closing. */
export function slotsFor(opens: string, closes: string): string[] {
  const out: string[] = [];
  for (let m = toMin(opens); m + 30 <= toMin(closes); m += 30) out.push(toTime(m));
  return out;
}

export async function markNoticeRead(client: SupabaseClient, accountId: string, n: Pick<Notice, 'id'>) {
  await client
    .from('notice_reads')
    .upsert({ notice_id: n.id, account_id: accountId }, { onConflict: 'notice_id,account_id' });
}
