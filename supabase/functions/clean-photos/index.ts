// Creston Hub: remove photos nobody needs, on requests and profiles (M5, doc 15 parts 7 and 9,
// doc 05 §6).
//
// Called each night by the database job `photo-cleanup`, with the shared jobs secret. The
// database decides which photos go (private.photos_to_remove: a photo on no request after a day,
// three months after its request closed, never more than twelve months); this function removes
// the files through the Storage API, which SQL cannot do, then tells the database so the
// requests forget them. Nothing is logged but the count.

import postgres from 'npm:postgres@3.4.5';
import { createClient } from 'npm:@supabase/supabase-js@2.86.0';

const secret = Deno.env.get('JOBS_SECRET') ?? '';
const dbUrl = Deno.env.get('SUPABASE_DB_URL') ?? '';
const url = Deno.env.get('SUPABASE_URL') ?? '';

/** The project's secret key: the legacy service role key, or the default of the newer secret keys. */
function serviceKey(): string {
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (legacy) return legacy;
  try {
    const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}') as Record<string, string>;
    return keys.default ?? Object.values(keys)[0] ?? '';
  } catch {
    return '';
  }
}

function same(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST' || !same(req.headers.get('x-job-secret') ?? '', secret)) {
    return new Response('Not allowed', { status: 403 });
  }
  const key = serviceKey();
  if (!dbUrl || !url || !key) return new Response('Cleanup is not set up', { status: 503 });

  const sql = postgres(dbUrl, { max: 1, prepare: false });
  try {
    const rows = await sql<
      { bucket: string; name: string }[]
    >`select bucket, name from private.photos_to_remove()`;
    const storage = createClient(url, key, { auth: { persistSession: false } }).storage;
    const removed: Record<string, number> = {};
    for (const bucket of ['request-photos', 'profile-photos']) {
      const names = rows.filter((r) => r.bucket === bucket).map((r) => r.name);
      if (names.length === 0) continue;
      const { data, error } = await storage.from(bucket).remove(names);
      // One bucket refusing does not stop the other; tomorrow tries again.
      if (error) {
        console.warn(`clean-photos: storage refused ${bucket}`);
        continue;
      }
      // Only what Storage confirms gone; anything else is tried again tomorrow.
      const gone = (data ?? []).map((o) => o.name);
      await sql`select private.photos_removed(${bucket}, ${gone}::text[])`;
      removed[bucket] = gone.length;
    }
    return Response.json({ removed });
  } finally {
    await sql.end();
  }
});
