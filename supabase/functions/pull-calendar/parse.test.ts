import { describe, expect, it } from 'vitest';
import { parseCalendar, zoned } from './parse.ts';

const ZONE = 'Australia/Sydney';
const FROM = new Date('2027-03-01T00:00:00Z');
const TO = new Date('2027-07-01T00:00:00Z');

const cal = (...events: string[]) =>
  [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Google Inc//Google Calendar 70.9054//EN',
    'BEGIN:VTIMEZONE',
    'TZID:Australia/Sydney',
    'BEGIN:STANDARD',
    'TZOFFSETFROM:+1100',
    'TZOFFSETTO:+1000',
    'TZNAME:AEST',
    'DTSTART:19700405T030000',
    'RRULE:FREQ=YEARLY;BYMONTH=4;BYDAY=1SU',
    'END:STANDARD',
    'BEGIN:DAYLIGHT',
    'TZOFFSETFROM:+1000',
    'TZOFFSETTO:+1100',
    'TZNAME:AEDT',
    'DTSTART:19701004T020000',
    'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=1SU',
    'END:DAYLIGHT',
    'END:VTIMEZONE',
    ...events,
    'END:VCALENDAR',
  ].join('\r\n');

const ev = (...lines: string[]) => ['BEGIN:VEVENT', ...lines, 'END:VEVENT'].join('\r\n');

describe('parseCalendar', () => {
  it('reads a timed event in Sydney time, with place and plain text details', () => {
    const [e] = parseCalendar(
      cal(
        ev(
          'UID:a1@google.com',
          'SUMMARY:Formal dinner',
          'LOCATION:Test hall',
          'DESCRIPTION:Dress <b>formal</b><br>Bring a friend',
          'DTSTART;TZID=Australia/Sydney:20270310T190000',
          'DTEND;TZID=Australia/Sydney:20270310T210000',
        ),
      ),
      FROM,
      TO,
      ZONE,
    );
    expect(e).toEqual({
      uid: 'a1@google.com',
      title: 'Formal dinner',
      location: 'Test hall',
      details: 'Dress formal\nBring a friend',
      starts_at: '2027-03-10T08:00:00.000Z',
      ends_at: '2027-03-10T10:00:00.000Z',
      all_day: false,
    });
  });

  it('keeps an all day event on its day in Sydney', () => {
    const [e] = parseCalendar(
      cal(ev('UID:a2', 'SUMMARY:Retreat', 'DTSTART;VALUE=DATE:20270410', 'DTEND;VALUE=DATE:20270411')),
      FROM,
      TO,
      ZONE,
    );
    expect(e?.all_day).toBe(true);
    expect(e?.starts_at).toBe('2027-04-09T14:00:00.000Z');
    expect(e?.ends_at).toBeNull();
  });

  it('expands a weekly event, skips a removed week and follows a moved one', () => {
    const items = parseCalendar(
      cal(
        ev(
          'UID:w1',
          'SUMMARY:House meeting',
          'DTSTART;TZID=Australia/Sydney:20270302T190000',
          'DTEND;TZID=Australia/Sydney:20270302T200000',
          'RRULE:FREQ=WEEKLY;COUNT=4',
          'EXDATE;TZID=Australia/Sydney:20270309T190000',
        ),
        ev(
          'UID:w1',
          'RECURRENCE-ID;TZID=Australia/Sydney:20270316T190000',
          'SUMMARY:House meeting, moved',
          'DTSTART;TZID=Australia/Sydney:20270317T193000',
          'DTEND;TZID=Australia/Sydney:20270317T203000',
        ),
      ),
      FROM,
      TO,
      ZONE,
    );
    expect(items.map((i) => [i.title, i.starts_at])).toEqual([
      ['House meeting', '2027-03-02T08:00:00.000Z'],
      ['House meeting, moved', '2027-03-17T08:30:00.000Z'],
      ['House meeting', '2027-03-23T08:00:00.000Z'],
    ]);
    // A moved week keeps the id of the week it came from, so answers to it survive the move.
    expect(items[1]?.uid).toBe('w1|2027-03-16T19:00:00');
  });

  it('leaves out private, confidential and cancelled events, and anything outside the window', () => {
    const items = parseCalendar(
      cal(
        ev('UID:p1', 'SUMMARY:Committee only', 'CLASS:PRIVATE', 'DTSTART:20270310T080000Z'),
        ev('UID:p2', 'SUMMARY:Secret', 'CLASS:CONFIDENTIAL', 'DTSTART:20270310T080000Z'),
        ev('UID:p3', 'SUMMARY:Off', 'STATUS:CANCELLED', 'DTSTART:20270310T080000Z'),
        ev('UID:p4', 'SUMMARY:Long ago', 'DTSTART:20260310T080000Z'),
        ev('UID:p5', 'SUMMARY:Far ahead', 'DTSTART:20271010T080000Z'),
        ev('UID:ok', 'SUMMARY:Open day', 'DTSTART:20270310T080000Z'),
      ),
      FROM,
      TO,
      ZONE,
    );
    expect(items.map((i) => i.uid)).toEqual(['ok']);
  });

  it('a never ending rule stops at the window', () => {
    const items = parseCalendar(
      cal(ev('UID:d1', 'SUMMARY:Daily', 'DTSTART;TZID=Australia/Sydney:20270301T070000', 'RRULE:FREQ=DAILY')),
      FROM,
      TO,
      ZONE,
    );
    expect(items.length).toBeGreaterThan(100);
    expect(items.every((i) => new Date(i.starts_at) < TO)).toBe(true);
  });

  it('places wall clock times across daylight saving', () => {
    expect(zoned(2027, 4, 4, 9, 0, ZONE).toISOString()).toBe('2027-04-03T23:00:00.000Z');
    expect(zoned(2027, 10, 3, 9, 0, ZONE).toISOString()).toBe('2027-10-02T22:00:00.000Z');
    expect(zoned(2027, 1, 15, 9, 0, ZONE).toISOString()).toBe('2027-01-14T22:00:00.000Z');
  });
});
