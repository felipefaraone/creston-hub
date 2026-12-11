import { useFreshDay } from '../../../lib/useFreshDay.ts';
import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { dayIn, type Day } from '../../../lib/meals.ts';
import type {
  Corridor,
  Guide,
  HouseEvent,
  Notice,
  Person,
  Role,
  PersonRole,
  Rsvp,
} from '../../house/houseData.ts';

/* What the office, housekeeping and the committee manage (M4 block B). Each kind reads what its
   rules allow; a screen asks only for what it shows. */

export type Details = { person_id: string; email: string | null; mobile: string | null; room: string | null };
export type Invitation = {
  id: string;
  email: string;
  kind: string;
  person_id: string | null;
  accepted_at: string | null;
};
export type Diet = { person_id: string; diet: string };
export type Setting = { key: string; value: unknown; description: string | null };

export type StaffData = {
  today: Day;
  zone: string;
  people: Person[];
  accounts: { id: string; kind: string; person_id: string | null }[];
  details: Details[];
  invitations: Invitation[];
  corridors: Corridor[];
  roles: Role[];
  personRoles: PersonRole[];
  diets: Diet[];
  guides: Guide[];
  notices: Notice[];
  events: HouseEvent[];
  rsvps: Rsvp[];
  ticks: { guide_id: string; person_id: string }[];
  settings: Setting[];
  /** Photos waiting for the office (M5). Empty for anyone but the office. */
  photos: { id: string; person_id: string; storage_path: string; submitted_at: string }[];
};

/** A table this kind is not granted comes back empty; any other failure (a lost connection) is
    an error, so the screen offers Try again instead of saying "nobody here" (review, 5 Dec). */
const rows = <T>(q: { data: unknown; error: unknown }): T[] => {
  if (q.error) {
    if ((q.error as { code?: string }).code === '42501') return [];
    throw q.error;
  }
  return (q.data as T[] | null) ?? [];
};

/** Reads everything the screens use. A table the kind cannot read comes back empty. */
export async function loadStaff(client: SupabaseClient): Promise<StaffData> {
  const s = await client.from('settings').select('key, value, description');
  if (s.error) throw s.error;
  const settings = rows<Setting>(s);
  const tz = settings.find((x) => x.key === 'college.timezone')?.value;
  const zone = typeof tz === 'string' ? tz : 'Australia/Sydney';
  const today = dayIn(new Date(), zone);
  const [
    people,
    accounts,
    details,
    invitations,
    corridors,
    roles,
    personRoles,
    diets,
    guides,
    notices,
    events,
    rsvps,
    ticks,
    photos,
  ] = await Promise.all([
    client
      .from('people')
      .select('id, full_name, nickname, active, corridor_id, birthday_day, birthday_month, photo_path')
      .order('full_name'),
    client.from('accounts').select('id, kind, person_id'),
    client.from('person_details').select('person_id, email, mobile, room'),
    client.from('invitations').select('id, email, kind, person_id, accepted_at'),
    client.from('corridors').select('id, name, colour'),
    client.from('roles').select('id, key, label'),
    client.from('person_roles').select('person_id, role_id'),
    client.from('person_diets').select('person_id, diet'),
    client
      .from('guides')
      .select('id, slug, title, body_md, category, review_due_on, settling_task, sort, updated_at')
      .order('sort'),
    client
      .from('notices')
      .select('id, title, body, important, published_at, expires_at, created_by')
      .order('published_at', { ascending: false }),
    client
      .from('events')
      .select(
        'id, title, details, location, starts_at, ends_at, all_day, rsvp_required, source, created_by, more_url, more_label, reply_by, organiser_id',
      )
      .gte('starts_at', new Date(Date.now() - 7 * 86400000).toISOString())
      .order('starts_at'),
    client.from('rsvps').select('event_id, person_id, response'),
    client.from('guide_ticks').select('guide_id, person_id'),
    client
      .from('photo_queue')
      .select('id, person_id, storage_path, submitted_at')
      .eq('status', 'pending')
      .order('submitted_at'),
  ]);
  return {
    today,
    zone,
    settings,
    people: rows(people),
    accounts: rows(accounts),
    details: rows(details),
    invitations: rows(invitations),
    corridors: rows(corridors),
    roles: rows(roles),
    personRoles: rows(personRoles),
    diets: rows(diets),
    guides: rows(guides),
    notices: rows(notices),
    events: rows(events),
    rsvps: rows(rsvps),
    ticks: rows(ticks),
    photos: rows(photos),
  };
}

export function useStaff(client: SupabaseClient) {
  const [data, setData] = useState<StaffData | null>(null);
  const [failed, setFailed] = useState(false);
  const reload = useCallback(async (): Promise<boolean> => {
    try {
      setData(await loadStaff(client));
      setFailed(false);
      return true;
    } catch {
      setFailed(true);
      return false;
    }
  }, [client]);
  useEffect(() => {
    let live = true;
    loadStaff(client).then(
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
  }, [client]);
  useFreshDay(data?.today, data?.zone, reload);
  return { data, failed, reload };
}

export const must = (q: { error: unknown }) => {
  if (q.error) throw q.error;
};

/** The database's own refusals, said plainly. Messages from settings checks are already plain. */
export function staffRefusal(error: unknown): string {
  const e = (error ?? {}) as { message?: string; code?: string };
  const m = e.message ?? '';
  if (
    /must|needs|cannot|already|Only|Unknown time zone|not invited|invitation/i.test(m) &&
    e.code &&
    e.code !== 'PGRST301'
  ) {
    return m.endsWith('.') ? m : `${m}.`;
  }
  if (e.code === '23505') return 'That is already there.';
  if (e.code === '23514') return 'That value is not allowed.';
  if (/Failed to fetch|NetworkError|Load failed|network/i.test(m) || !e.code)
    return 'Could not save. Check your internet and try again.';
  return 'That could not be saved. Please try again.';
}

export const DIETS: [string, string][] = [
  ['gluten_free', 'Gluten free'],
  ['no_beef', 'No beef'],
  ['no_meat', 'No meat'],
  ['no_pork', 'No pork'],
  ['halal', 'Halal'],
];

export const KIND_WORD: Record<string, string> = {
  resident: 'Resident',
  admin: 'Office',
  housekeeping: 'Housekeeping',
  cook: 'Cook',
  committee: 'House Committee',
};
