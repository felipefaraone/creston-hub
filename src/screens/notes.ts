import type { SupabaseClient } from '@supabase/supabase-js';

/* Notifications as stored (doc 16), read by the Notifications page and the bell's panel. */

export type Note = {
  id: string;
  kind: string;
  title: string;
  body: string | null;
  link_path: string | null;
  created_at: string;
  read_at: string | null;
};

export const ZONE = 'Australia/Sydney';

export async function loadNotes(client: SupabaseClient, limit = 100): Promise<Note[]> {
  const q = await client
    .from('notifications')
    .select('id, kind, title, body, link_path, created_at, read_at')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (q.error) throw q.error;
  return q.data as Note[];
}

/** Marks notifications read and tells the bell to count again. */
export async function markRead(client: SupabaseClient, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await client.from('notifications').update({ read_at: new Date().toISOString() }).in('id', ids);
  window.dispatchEvent(new Event('creston:notes'));
}
