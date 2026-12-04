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

/** Most occurrences one calendar may add, so a runaway rule cannot flood the diary. */
const MAX = 1000;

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

/** Private or confidential events are the committee's own business, never the house's. */
function isPublic(c: ICAL.Component): boolean {
  const cls = String(c.getFirstPropertyValue('class') ?? 'PUBLIC').toUpperCase();
  const status = String(c.getFirstPropertyValue('status') ?? '').toUpperCase();
  return cls === 'PUBLIC' && status !== 'CANCELLED';
}

export function parseCalendar(text: string, from: Date, to: Date, zone: string): Imported[] {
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
  const add = (uid: string, item: ICAL.Event, start: ICAL.Time, end: ICAL.Time | null) => {
    if (out.length >= MAX || !isPublic(item.component)) return;
    const s = instant(start, zone);
    if (s < from || s >= to) return;
    const allDay = start.isDate;
    const e = end ? instant(end, zone) : null;
    out.push({
      uid,
      title: String(item.summary ?? '').trim() || 'Event',
      location: String(item.location ?? '').trim() || null,
      details: plain(item.description),
      starts_at: s.toISOString(),
      // An all day event ends at the next midnight; the diary only needs the day.
      ends_at: allDay || !e || e <= s ? null : e.toISOString(),
      all_day: allDay,
    });
  };

  for (const e of singles) add(e.uid, e, e.startDate, e.endDate ?? null);
  for (const [uid, e] of masters) {
    if (!isPublic(e.component)) continue;
    const it = e.iterator();
    for (let next = it.next(), n = 0; next && n < MAX; next = it.next(), n++) {
      if (instant(next, zone) >= to) break;
      const d = e.getOccurrenceDetails(next);
      add(`${uid}|${next.toString()}`, d.item, d.startDate, d.endDate ?? null);
    }
  }
  return out;
}
