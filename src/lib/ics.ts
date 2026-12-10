/* Calendar files (.ics) for "Add to my calendar" (doc 11 M4, ICS export). Built on the phone and
   downloaded; nothing is published or shared from the server. */

export type CalItem = {
  uid: string;
  title: string;
  start: Date;
  end?: Date | null;
  location?: string | null;
  details?: string | null;
  /** An all day item: the college day it falls on, as YYYY-MM-DD. */
  day?: string | null;
};

const nextDay = (d: string) => {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + 1);
  return t.toISOString().slice(0, 10);
};

const stamp = (d: Date) =>
  d
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
const text = (s: string) =>
  s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

export function icsText(items: CalItem[], now: Date = new Date()): string {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Creston Hub//EN', 'CALSCALE:GREGORIAN'];
  for (const it of items) {
    const end = it.end ?? new Date(it.start.getTime() + 60 * 60 * 1000);
    lines.push(
      'BEGIN:VEVENT',
      `UID:${it.uid}@creston-hub`,
      `DTSTAMP:${stamp(now)}`,
      ...(it.day
        ? [
            `DTSTART;VALUE=DATE:${it.day.replace(/-/g, '')}`,
            `DTEND;VALUE=DATE:${nextDay(it.day).replace(/-/g, '')}`,
          ]
        : [`DTSTART:${stamp(it.start)}`, `DTEND:${stamp(end)}`]),
      `SUMMARY:${text(it.title)}`,
    );
    if (it.location) lines.push(`LOCATION:${text(it.location)}`);
    if (it.details) lines.push(`DESCRIPTION:${text(it.details)}`);
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return `${lines.join('\r\n')}\r\n`;
}

/** A file name people recognise in Downloads: the event's own title, without characters that
    break on Windows or macOS. */
export function fileName(title: string): string {
  const clean = title
    .replace(/[\\/:*?"<>|#&']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
  return clean || 'Creston event';
}

/** Google Calendar's own "new event" page, filled in. One event only; nothing leaves the phone
    until she presses Save there. */
export function googleLink(it: CalItem): string {
  const end = it.end ?? new Date(it.start.getTime() + 60 * 60 * 1000);
  const dates = it.day
    ? `${it.day.replace(/-/g, '')}/${nextDay(it.day).replace(/-/g, '')}`
    : `${stamp(it.start)}/${stamp(end)}`;
  const q = new URLSearchParams({ action: 'TEMPLATE', text: it.title, dates });
  if (it.location) q.set('location', it.location);
  if (it.details) q.set('details', it.details);
  return `https://calendar.google.com/calendar/render?${q.toString()}`;
}

/** Outlook's own "new event" page, filled in: `office` for a work or university account
    (Microsoft 365), `live` for an Outlook.com account. One event only. */
export function outlookLink(it: CalItem, host: 'office' | 'live'): string {
  const end = it.end ?? new Date(it.start.getTime() + 60 * 60 * 1000);
  const q = new URLSearchParams({ path: '/calendar/action/compose', rru: 'addevent', subject: it.title });
  if (it.day) {
    q.set('startdt', it.day);
    q.set('enddt', nextDay(it.day));
    q.set('allday', 'true');
  } else {
    q.set('startdt', it.start.toISOString());
    q.set('enddt', end.toISOString());
  }
  if (it.location) q.set('location', it.location);
  if (it.details) q.set('body', it.details);
  const base = host === 'office' ? 'https://outlook.office.com' : 'https://outlook.live.com';
  return `${base}/calendar/0/deeplink/compose?${q.toString()}`;
}

export function downloadIcs(name: string, items: CalItem[]) {
  const url = URL.createObjectURL(new Blob([icsText(items)], { type: 'text/calendar' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${name}.ics`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
