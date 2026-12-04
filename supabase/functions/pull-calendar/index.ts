// Creston Hub: pull the committee's Google Calendar into the diary (M5, J4, H16).
//
// Called each hour by the database job `calendar-pull`, with the shared jobs secret, and only
// while a calendar is linked. Reads the calendar's secret address from the database, fetches it,
// and hands every public event from yesterday to 120 days ahead to private.calendar_import.
// Private and confidential events are left out. Logs nothing but counts and status codes.

import postgres from 'postgres';
import { calendarIdOf, parseCalendar } from './parse.ts';

const secret = Deno.env.get('JOBS_SECRET') ?? '';
const dbUrl = Deno.env.get('SUPABASE_DB_URL') ?? '';
const ZONE = 'Australia/Sydney';
const LIMIT = 2 * 1024 * 1024;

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
  if (!dbUrl) return new Response('Not set up', { status: 503 });
  const sql = postgres(dbUrl, { max: 1, prepare: false });
  const fail = async (reason: string) => {
    await sql`select private.calendar_failed(${reason})`;
    return Response.json({ ok: false, reason });
  };
  try {
    const [{ url }] = await sql<{ url: string | null }[]>`select private.calendar_address() as url`;
    if (!url) return Response.json({ ok: true, linked: false });
    // The address was checked when it was saved; check again before fetching anything.
    if (!/^https:\/\/calendar\.google\.com\/calendar\/ical\/[^/?#\s]+\/[^/?#\s]+\/basic\.ics$/.test(url)) {
      return await fail('That calendar address is not a Google Calendar address');
    }
    let res: Response;
    try {
      res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(15000) });
    } catch {
      return await fail('Google Calendar did not answer');
    }
    if (!res.ok) {
      return await fail(
        res.status === 404
          ? 'Google Calendar says the address is wrong or was reset'
          : `Google Calendar refused (${res.status})`,
      );
    }
    const text = await res.text();
    if (text.length > LIMIT) return await fail('The calendar is too big to read');
    const from = new Date(Date.now() - 86400000);
    const to = new Date(Date.now() + 120 * 86400000);
    let parsed;
    try {
      parsed = parseCalendar(text, from, to, ZONE, calendarIdOf(url));
    } catch {
      return await fail('The calendar could not be read');
    }
    try {
      await sql`select private.calendar_import(${sql.json(parsed.items)}::jsonb, ${from}, ${to}, ${parsed.complete})`;
    } catch {
      return await fail('The calendar was read but could not be saved');
    }
    return Response.json({ ok: true, events: parsed.items.length, complete: parsed.complete });
  } finally {
    await sql.end();
  }
});
