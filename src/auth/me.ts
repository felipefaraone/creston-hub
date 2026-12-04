import type { SupabaseClient } from '@supabase/supabase-js';
import { isKind, type Kind } from '../shell/tabs.ts';

/* Who is signed in: her login, its kind, and the directory row behind it.
   Read under the access rules like any other row (doc 15 part 2). */

export type Corridor = { name: string; colour: 'yellow' | 'red' | 'blue' };

export type Me = {
  accountId: string;
  kind: Kind;
  /** Null only for the shared House Committee login. */
  personId: string | null;
  fullName: string;
  nickname: string | null;
  corridor: Corridor | null;
  /** Her approved photo, if any (M5). */
  photoPath?: string | null;
};

type Row = {
  id?: string;
  kind: string;
  person: {
    id?: string;
    full_name: string;
    nickname: string | null;
    photo_path?: string | null;
    corridor?: Corridor | null;
  } | null;
};

export const ME_SELECT =
  'id, kind, person:people(id, full_name, nickname, photo_path, corridor:corridors(name, colour))';

/** null: no readable login row (left, or not set up). Throws when it could not be checked. */
export async function loadMe(client: SupabaseClient, userId: string): Promise<Me | null> {
  const { data, error } = await client.from('accounts').select(ME_SELECT).eq('id', userId).maybeSingle();
  if (error) throw error;
  const row = data as Row | null;
  if (!row || !isKind(row.kind)) return null;
  return {
    accountId: row.id ?? userId,
    kind: row.kind,
    personId: row.person?.id ?? null,
    fullName: row.person?.full_name ?? 'House Committee',
    nickname: row.person?.nickname ?? null,
    corridor: row.person?.corridor ?? null,
    photoPath: row.person?.photo_path ?? null,
  };
}

const TITLES = ['Dr', 'Fr', 'Sr', 'Mr', 'Mrs', 'Ms'];

/** Her name without a title, as the prototype shows it (`plainName`). */
export function plainName(name: string): string {
  return name
    .split(/\s+/)
    .filter((w) => w && !TITLES.includes(w))
    .join(' ');
}

/** What she is called in a greeting: her nickname, else her first name. */
export function calledName(me: Pick<Me, 'fullName' | 'nickname'>): string {
  return me.nickname?.trim() || plainName(me.fullName).split(' ')[0] || me.fullName;
}

export function initials(name: string): string {
  return plainName(name)
    .split(' ')
    .map((w) => w[0] ?? '')
    .slice(0, 2)
    .join('')
    .toUpperCase();
}
