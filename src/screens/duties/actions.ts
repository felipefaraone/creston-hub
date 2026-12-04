import type { SupabaseClient } from '@supabase/supabase-js';
import type { Duty, Request, RequestKind } from './data.ts';

/* Writes for duties and requests. Each is checked again by the database: these only ask. */

const must = (q: { error: unknown }) => {
  if (q.error) throw q.error;
};

/** She asks for cover. The reason, if any, goes in the conversation, which only staff see: the
    request itself is visible to every resident, so it carries no text (doc 15). */
export async function askForCover(client: SupabaseClient, accountId: string, duty: Duty, why: string) {
  const q = await client
    .from('requests')
    .insert({
      kind: 'cover',
      status: 'open',
      created_by: accountId,
      route_to: 'admin',
      assignment_id: duty.id,
      subject: '',
    })
    .select('id')
    .single();
  must(q);
  const reason = why.trim();
  if (reason) await sendMessage(client, accountId, (q.data as { id: string }).id, reason);
}

export async function withdrawRequest(client: SupabaseClient, request: Pick<Request, 'id'>) {
  must(await client.from('requests').update({ status: 'withdrawn' }).eq('id', request.id));
}

export async function offerCover(client: SupabaseClient, request: Pick<Request, 'id'>) {
  must(await client.rpc('offer_cover', { request: request.id }));
}

export async function confirmCover(client: SupabaseClient, request: Pick<Request, 'id'>) {
  must(await client.rpc('confirm_cover', { request: request.id }));
}

export async function sendMessage(
  client: SupabaseClient,
  accountId: string,
  requestId: string,
  body: string,
) {
  must(
    await client
      .from('request_messages')
      .insert({ request_id: requestId, author: accountId, body: body.trim() }),
  );
}

/** A new request from Help. Routing follows the kind (management notes p.3 [C]). */
export const ROUTE: Record<Exclude<RequestKind, 'cover' | 'guest'>, 'admin' | 'housekeeping'> = {
  car: 'admin',
  broken: 'housekeeping',
  meal_feedback: 'housekeeping',
  message: 'admin',
  other: 'admin',
};

export const PHOTO_BUCKET = 'request-photos';

export async function ask(
  client: SupabaseClient,
  accountId: string,
  kind: keyof typeof ROUTE,
  subject: string,
  body: string,
  photo?: Blob | null,
  routeTo?: 'admin' | 'housekeeping',
) {
  let photoPath: string | null = null;
  if (photo) {
    // Her own folder, a fresh name: the database checks both (migration 18).
    photoPath = `${accountId}/${crypto.randomUUID()}.jpg`;
    const up = await client.storage
      .from(PHOTO_BUCKET)
      .upload(photoPath, photo, { contentType: 'image/jpeg', cacheControl: '0' });
    if (up.error) throw up.error;
  }
  must(
    await client.from('requests').insert({
      kind,
      status: 'open',
      created_by: accountId,
      route_to: routeTo ?? ROUTE[kind],
      subject: subject.trim(),
      body: body.trim() || null,
      photo_path: photoPath,
    }),
  );
}

/** Staff take a request on: it is theirs, and the asker sees someone has picked it up. */
export async function claim(client: SupabaseClient, accountId: string, request: Pick<Request, 'id'>) {
  must(await client.from('requests').update({ status: 'claimed', owner: accountId }).eq('id', request.id));
}

export async function close(
  client: SupabaseClient,
  request: Pick<Request, 'id'>,
  status: 'done' | 'declined',
) {
  must(
    await client
      .from('requests')
      .update({ status, closed_at: new Date().toISOString() })
      .eq('id', request.id),
  );
}

export async function moveInbox(
  client: SupabaseClient,
  request: Pick<Request, 'id'>,
  to: 'admin' | 'housekeeping',
) {
  must(await client.from('requests').update({ route_to: to }).eq('id', request.id));
}
