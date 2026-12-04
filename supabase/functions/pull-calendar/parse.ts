// Turns a Google Calendar iCal file into the events the diary keeps (M5, J4, H16).
// Shared by the Edge Function (Deno) and the unit tests (Node), so it uses nothing but ical.js.

import ICAL from 'ical.js';

export type Imported = {
  uid: string;
  title: string;
  location: string | null;
  details: string | null;
  starts_at: string;
  ends_at: string | null;
  all_day: boolean;
};

/** Most events one calendar may add, and most occurrences one series may add, so a runaway rule
    cannot flood the diary (fresh review B2). */
const MAX = 1000;
const PER_SERIES = 200;
/** Most steps through one rule, counting the ones before the window (B3). */
const STEPS = 20000;
/** Rules finer than daily are not a house event: left out. */
const TOO_OFTEN = new Set(['SECONDLY', 'MINUTELY', 'HOURLY']);

/** A short stable id for an id too long to keep (B4): FNV-1a, 64 bits, as hex. */
export function shortId(s: string): string {
  if (s.length <= 200) return s;
  let h = 0xcbf29ce484222325n;
  for (let i = 0; i < s.length; i++) {
    h ^= BigInt(s.charCodeAt(i));
    h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return `h:${h.toString(16)}`;
}

export type Parsed = { items: Imported[]; complete: boolean };

/** The instant a wall clock time in `zone` happens (dates and floating times are the college's). */
export function zoned(y: number, mo: number, d: number, h: number, mi: number, zone: string): Date {
  const want = Date.UTC(y, mo - 1, d, h, mi);
  let t = want;
  for (let i = 0; i < 3; i++) {
    const parts: Record<string, string> = Object.fromEntries(
      new Intl.DateTimeFormat('en-US', {
        timeZone: zone,
        hourCycle: 'h23',
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
        hour: 'numeric',
        minute: 'numeric',
      })
        .formatToParts(new Date(t))
        .map((p) => [p.type, p.value]),
    );
    const n = (k: string) => Number(parts[k] ?? 0);
    const seen = Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'));
    t += want - seen;
  }
  return new Date(t);
}

function instant(t: ICAL.Time, zone: string): Date {
  const floating = !t.zone || t.zone.tzid === 'floating';
  if (t.isDate || floating)
    return zoned(t.year, t.month, t.day, t.isDate ? 0 : t.hour, t.isDate ? 0 : t.minute, zone);
  return t.toJSDate();
}

/** Plain text from a description that may carry Google's HTML. */
function plain(s: unknown): string | null {
  if (typeof s !== 'string') return null;
  const text = s
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();
  return text || null;
}

/** Private or confidential events are the committee's own business, never the house's. An event
    with no class follows the calendar's default visibility and counts as public [A]. An invitation
    from someone else (guests listed, organised by another address) is not the committee's own
    event and stays out, so a stranger's invitation never reaches the diary (B2) [A]. */
function isHouseEvent(c: ICAL.Component, calendarId: string | null): boolean {
  const cls = String(c.getFirstPropertyValue('class') ?? 'PUBLIC').toUpperCase();
  const status = String(c.getFirstPropertyValue('status') ?? '').toUpperCase();
  if (cls !== 'PUBLIC' || status === 'CANCELLED') return false;
  const organiser = String(c.getFirstPropertyValue('organizer') ?? '')
    .replace(/^mailto:/i, '')
    .toLowerCase();
  const invited = c.getAllProperties('attendee').length > 0;
  return !(invited && calendarId && organiser && organiser !== calendarId);
}

/** The calendar's own address, from its secret iCal address: …/ical/<calendar id>/private-…/basic.ics */
export function calendarIdOf(url: string): string | null {
  const m = /\/calendar\/ical\/([^/]+)\//.exec(url);
  if (!m?.[1]) return null;
  try {
    return decodeURIComponent(m[1]).toLowerCase();
  } catch {
    return null;
  }
}

export function parseCalendar(
  text: string,
  from: Date,
  to: Date,
  zone: string,
  calendarId: string | null = null,
): Parsed {
  const root = new ICAL.Component(ICAL.parse(text));
  for (const tz of root.getAllSubcomponents('vtimezone')) {
    const t = new ICAL.Timezone(tz);
    if (!ICAL.TimezoneService.has(t.tzid)) ICAL.TimezoneService.register(t);
  }
  const vevents = root.getAllSubcomponents('vevent');
  const masters = new Map<string, ICAL.Event>();
  const singles: ICAL.Event[] = [];
  for (const v of vevents) {
    const e = new ICAL.Event(v);
    if (!e.uid || !e.startDate) continue;
    if (e.isRecurrenceException()) continue;
    if (e.isRecurring()) masters.set(e.uid, e);
    else singles.push(e);
  }
  for (const v of vevents) {
    const e = new ICAL.Event(v);
    if (e.isRecurrenceException()) masters.get(e.uid)?.relateException(e);
  }

  const out: Imported[] = [];
  let complete = true;
  /** True when the event was added. */
  const add = (uid: string, item: ICAL.Event, start: ICAL.Time, end: ICAL.Time | null): boolean => {
    if (!isHouseEvent(item.component, calendarId)) return false;
    const s = instant(start, zone);
    if (s < from || s >= to) return false;
    if (out.length >= MAX) {
      complete = false;
      return false;
    }
    const allDay = start.isDate;
    const e = end ? instant(end, zone) : null;
    out.push({
      uid: shortId(uid),
      title: String(item.summary ?? '').trim() || 'Event',
      location: String(item.location ?? '').trim() || null,
      details: plain(item.description),
      starts_at: s.toISOString(),
      // An all day event ends at the next midnight; the diary only needs the day.
      ends_at: allDay || !e || e <= s ? null : e.toISOString(),
      all_day: allDay,
    });
    return true;
  };

  for (const e of singles) add(e.uid, e, e.startDate, e.endDate ?? null);
  for (const [uid, e] of masters) {
    if (!isHouseEvent(e.component, calendarId)) continue;
    const rule = e.component.getFirstPropertyValue('rrule') as { freq?: string } | null;
    if (rule?.freq && TOO_OFTEN.has(rule.freq.toUpperCase())) continue;
    const it = e.iterator();
    let added = 0;
    for (let next = it.next(), steps = 0; next; next = it.next(), steps++) {
      if (steps >= STEPS || added >= PER_SERIES) {
        complete = false;
        break;
      }
      if (instant(next, zone) >= to) break;
      const d = e.getOccurrenceDetails(next);
      if (add(`${uid}|${next.toString()}`, d.item, d.startDate, d.endDate ?? null)) added++;
    }
  }
  return { items: out, complete };
}
