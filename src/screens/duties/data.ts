import { useFreshDay } from '../../lib/useFreshDay.ts';
import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { addDays, dayIn, mondayOf, type Day } from '../../lib/meals.ts';
import { clockWords, longDate, niceDay } from '../../lib/dates.ts';
import { plainName } from '../../auth/me.ts';

/* Duties and requests, read flat and joined here (M3). Every read goes through the access rules:
   a resident sees published duties, her own requests, and other residents' open cover requests;
   the office and housekeeping see their rosters and inboxes (doc 15 part 2). */

export type DutyKey = 'reception' | 'night_phone' | 'kitchen_shift' | 'cake' | string;
export type DutyType = {
  id: string;
  key: DutyKey;
  name: string;
  confirmed_by: 'admin' | 'housekeeping';
  sort: number;
};
export type Duty = {
  id: string;
  duty_type_id: string;
  person_id: string;
  on_date: Day;
  starts_at: string | null;
  ends_at: string | null;
  published_at: string | null;
  /** Birthday cake only: whose birthday, and whether she took it herself (migration 19). */
  about_person_id?: string | null;
  /** The login that put this duty on. A cake she took herself has hers (take_cake). */
  created_by?: string | null;
};
export type Person = { id: string; full_name: string; nickname: string | null; active: boolean };
export type Account = { id: string; kind: string; person_id: string | null };

export type RequestKind = 'cover' | 'car' | 'broken' | 'guest' | 'meal_feedback' | 'message' | 'other';
export type RequestStatus = 'open' | 'offered' | 'claimed' | 'done' | 'declined' | 'withdrawn';
export type Request = {
  id: string;
  kind: RequestKind;
  status: RequestStatus;
  subject: string;
  body: string | null;
  route_to: 'admin' | 'housekeeping';
  created_by: string | null;
  about_person_id: string | null;
  assignment_id: string | null;
  covered_by_person_id: string | null;
  owner: string | null;
  photo_path?: string | null;
  created_at: string;
  closed_at: string | null;
};
/** A message the office or housekeeping started (only staff can address a request to someone,
    doc 15 part 2). It is its sender's from the start: never "nobody has this" (review, 5 Dec). */
export const staffStarted = (r: Pick<Request, 'kind' | 'about_person_id'>) =>
  r.kind === 'message' && r.about_person_id !== null;

export type Message = {
  id: string;
  request_id: string;
  author: string | null;
  body: string;
  created_at: string;
};

export const REQUEST_COLUMNS =
  'id, kind, status, subject, body, route_to, created_by, about_person_id, assignment_id, covered_by_person_id, owner, photo_path, created_at, closed_at';
export const DUTY_COLUMNS =
  'id, duty_type_id, person_id, on_date, starts_at, ends_at, published_at, about_person_id, created_by';

export type Chore = { id: string; person_id: string; title: string; starts_on: Day; ends_on: Day };

export type House = {
  today: Day;
  /** The first day loaded. */
  from: Day;
  zone: string;
  /** The night phone's number from settings, empty until the office sets it (M5). */
  nightPhone: string;
  chores: Chore[];
  types: DutyType[];
  people: Person[];
  accounts: Account[];
  duties: Duty[];
  requests: Request[];
};

const ok = <T>(q: { data: unknown; error: unknown }): T => {
  if (q.error) throw q.error;
  return q.data as T;
};

type Window = { days: number; /** Weeks from this week's Monday; without it, from today. */ week?: number };

/** Duties for `days` days, every request she can see, and the names behind them. */
export async function loadHouse(client: SupabaseClient, opts: Window): Promise<House> {
  const settingsQ = await client
    .from('settings')
    .select('key, value')
    .in('key', ['college.timezone', 'night_phone.number']);
  const settings = Object.fromEntries(
    ok<{ key: string; value: unknown }[]>(settingsQ).map((r) => [r.key, r.value]),
  );
  const zone =
    typeof settings['college.timezone'] === 'string' ? settings['college.timezone'] : 'Australia/Sydney';
  const nightPhone = typeof settings['night_phone.number'] === 'string' ? settings['night_phone.number'] : '';
  const today = dayIn(new Date(), zone);
  const from = opts.week === undefined ? today : addDays(mondayOf(today), 7 * opts.week);
  const last = addDays(from, opts.days - 1);
  const [types, people, accounts, duties, requests, chores] = await Promise.all([
    client.from('duty_types').select('id, key, name, confirmed_by, sort').order('sort'),
    client.from('people').select('id, full_name, nickname, active'),
    client.from('accounts').select('id, kind, person_id'),
    client
      .from('assignments')
      .select(DUTY_COLUMNS)
      .gte('on_date', from)
      .lte('on_date', last)
      .order('on_date'),
    client.from('requests').select(REQUEST_COLUMNS).order('created_at', { ascending: false }),
    client
      .from('chores')
      .select('id, person_id, title, starts_on, ends_on')
      .lte('starts_on', last)
      .gte('ends_on', from),
  ]);
  return {
    today,
    from,
    zone,
    nightPhone,
    chores: ok<Chore[]>(chores),
    types: ok<DutyType[]>(types),
    people: ok<Person[]>(people),
    accounts: ok<Account[]>(accounts),
    duties: ok<Duty[]>(duties),
    requests: ok<Request[]>(requests),
  };
}

/** Loads on mount; `reload` resolves true once the screen shows what the database holds. */
export function useHouse(client: SupabaseClient, opts: Window) {
  const [data, setData] = useState<House | null>(null);
  const [failed, setFailed] = useState(false);
  const { week, days } = opts;

  const reload = useCallback(async (): Promise<boolean> => {
    try {
      setData(await loadHouse(client, { week, days }));
      setFailed(false);
      return true;
    } catch {
      setFailed(true);
      return false;
    }
  }, [client, week, days]);

  useEffect(() => {
    let live = true;
    loadHouse(client, { week, days }).then(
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
  }, [client, week, days]);

  useFreshDay(data?.today, data?.zone, reload);
  return { data, failed, reload };
}

// ---- words ----------------------------------------------------------------------------------

export const hhmm = (t: string | null) => (t ? t.slice(0, 5) : null);

/** "10am to 11am", "10am", or nothing for an untimed duty such as the night phone. */
export function timeWords(d: Pick<Duty, 'starts_at' | 'ends_at'>): string | null {
  const a = hhmm(d.starts_at);
  const b = hhmm(d.ends_at);
  if (!a) return null;
  return b ? `${clockWords(a)} to ${clockWords(b)}` : clockWords(a);
}

/** A duty with no clock time, in words: whose cake, or the night phone tonight (review, 5 Dec). */
export function untimed(h: Pick<House, 'types' | 'people'>, d: Duty): { at: string; words: string } {
  if (typeOf(h, d)?.key === 'cake') {
    const who = d.about_person_id ? called(personOf(h, d.about_person_id)) : 'a birthday';
    return { at: 'Cake', words: `For ${who}` };
  }
  return { at: 'Night', words: 'Tonight' };
}

/** "Reception, Monday 2 March, 10am to 11am" */
export function dutyWords(d: Duty, type: DutyType | undefined, withDay = true): string {
  const t = timeWords(d);
  return [type?.name ?? 'Duty', withDay ? longDate(d.on_date) : null, t].filter(Boolean).join(', ');
}

export function typeOf(h: Pick<House, 'types'>, d: Pick<Duty, 'duty_type_id'>): DutyType | undefined {
  return h.types.find((t) => t.id === d.duty_type_id);
}

export function personOf(h: Pick<House, 'people'>, id: string | null): Person | undefined {
  return id ? h.people.find((p) => p.id === id) : undefined;
}

/** First name or nickname, as people are called on screen. */
export function called(p: Person | undefined): string {
  if (!p) return 'Someone';
  return p.nickname?.trim() || plainName(p.full_name).split(' ')[0] || p.full_name;
}

export function fullName(p: Person | undefined): string {
  return p ? plainName(p.full_name) : 'Someone who has left';
}

/** Whoever holds this login: a person's name, or the staff role. */
export function accountName(h: Pick<House, 'accounts' | 'people'>, accountId: string | null): string {
  const a = h.accounts.find((x) => x.id === accountId);
  if (!a) return 'Someone who has left';
  if (a.kind === 'committee') return 'House Committee';
  return fullName(personOf(h, a.person_id));
}

export function staffName(kind: 'admin' | 'housekeeping'): string {
  return kind === 'admin' ? 'The office' : 'Housekeeping';
}

/** A short label for a day relative to today: "Today", "Tomorrow", "Tue 17 Feb". */
export function dayLabel(day: Day, today: Day): string {
  if (day === today) return 'Today';
  if (day === addDays(today, 1)) return 'Tomorrow';
  return niceDay(day);
}

/** What the database says when it refuses, in a plain sentence. */
export function houseRefusal(error: unknown): string {
  const e = (error ?? {}) as { message?: string; code?: string };
  const m = e.message ?? '';
  const known = [
    'You cannot cover your own duty',
    'Someone else has already offered',
    'That duty has already happened',
    'You already have that duty',
    'Nobody has offered to cover yet',
    'The person who offered has left the college',
    'She already has that duty',
    'That cover request no longer exists',
  ];
  const hit = known.find((k) => m.includes(k));
  if (hit) return `${hit}.`;
  // The daily limit on requests (doc 05 §5) speaks for itself.
  if (m.startsWith('That is a lot of')) return m;
  if (e.code === '23505') return 'She already has that duty at that time.';
  if (e.code === '23P01') return 'She already has a chore for some of those dates.';
  if (/Failed to fetch|NetworkError|Load failed|network/i.test(m) || !e.code) {
    return 'Could not save. Check your internet and try again.';
  }
  return 'That could not be saved. Please try again.';
}
