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

export function downloadIcs(name: string, items: CalItem[]) {
  const url = URL.createObjectURL(new Blob([icsText(items)], { type: 'text/calendar' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${name}.ics`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
