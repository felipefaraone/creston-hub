// Creston Hub: deliver new notifications to phones (M5, doc 13, doc 16).
//
// Called once a minute by the database job `push-send`, with a shared secret. It claims a batch
// through private.claim_push_batch(), which only ever includes people still in the house, sends
// each one with Web Push, and reports back which phones answered and which are gone.
// Notification text is already safe for a locked screen: fixed words, never a room, a reason or
// a message (doc 16). Nothing is logged about who received what.

import postgres from 'npm:postgres@3.4.5';
import webpush from 'npm:web-push@3.6.7';

const secret = Deno.env.get('JOBS_SECRET') ?? '';
const publicKey = Deno.env.get('VAPID_PUBLIC_KEY') ?? '';
const privateKey = Deno.env.get('VAPID_PRIVATE_KEY') ?? '';
const subject = Deno.env.get('VAPID_SUBJECT') ?? 'mailto:no-reply@hub.crestoncollege.edu.au';
const dbUrl = Deno.env.get('SUPABASE_DB_URL') ?? '';

type Row = {
  notification_id: string;
  subscription_id: string;
  endpoint: string;
  p256dh: string;
  auth_key: string;
  title: string;
  body: string | null;
  link_path: string | null;
};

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
  if (!publicKey || !privateKey || !dbUrl) return new Response('Push is not set up', { status: 503 });
  webpush.setVapidDetails(subject, publicKey, privateKey);

  const sql = postgres(dbUrl, { max: 1, prepare: false });
  try {
    const rows = await sql<Row[]>`select * from private.claim_push_batch()`;
    const delivered: string[] = [];
    const gone: string[] = [];
    const failed: Record<string, number> = {};
    await Promise.all(
      rows.map(async (r) => {
        const payload = JSON.stringify({
          title: r.title,
          body: r.body ?? '',
          link: r.link_path ?? '/',
          tag: r.notification_id,
        });
        try {
          await webpush.sendNotification(
            { endpoint: r.endpoint, keys: { p256dh: r.p256dh, auth: r.auth_key } },
            payload,
            { TTL: 3600, urgency: 'normal' },
          );
          delivered.push(r.subscription_id);
        } catch (e) {
          const status = (e as { statusCode?: number }).statusCode;
          // Gone for good: the phone unsubscribed or the app was removed (404, 410), or it was
          // made with keys since replaced (401, 403); she turns it on again from Profile. Anything
          // else stays in the bell: push is best effort and not retried, a late notice being worse
          // than none (H19).
          if (status === 404 || status === 410 || status === 401 || status === 403)
            gone.push(r.subscription_id);
          else failed[String(status ?? 'none')] = (failed[String(status ?? 'none')] ?? 0) + 1;
        }
      }),
    );
    await sql`select private.push_report(${delivered}::uuid[], ${gone}::uuid[])`;
    // Counts by status only, never who or what.
    if (Object.keys(failed).length)
      console.warn('send-push: not delivered by status', JSON.stringify(failed));
    return Response.json({ sent: delivered.length, removed: gone.length, failed });
  } finally {
    await sql.end();
  }
});
