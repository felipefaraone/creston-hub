import { describe, expect, it } from 'vitest';
import { fileName, googleLink, icsText, outlookLink } from './ics.ts';

describe('calendar file', () => {
  it('holds each item with UTC times, escaped text and a one hour default length', () => {
    const t = icsText(
      [
        {
          uid: 'e1',
          title: 'Formal dinner, all; welcome',
          start: new Date('2027-03-03T08:00:00Z'),
          location: 'Dining room',
        },
      ],
      new Date('2027-03-01T00:00:00Z'),
    );
    expect(t).toContain('BEGIN:VCALENDAR');
    expect(t).toContain('DTSTART:20270303T080000Z');
    expect(t).toContain('DTEND:20270303T090000Z');
    expect(t).toContain('SUMMARY:Formal dinner\\, all\\; welcome');
    expect(t).toContain('LOCATION:Dining room');
    expect(t.split('\r\n').filter((l) => l === 'BEGIN:VEVENT')).toHaveLength(1);
  });

  it('writes an all day item as a date, ending the next day', () => {
    const t = icsText(
      [{ uid: 'r', title: 'Retreat', start: new Date('2027-04-09T14:00:00Z'), day: '2027-04-10' }],
      new Date('2027-03-01T00:00:00Z'),
    );
    expect(t).toContain('DTSTART;VALUE=DATE:20270410');
    expect(t).toContain('DTEND;VALUE=DATE:20270411');
  });
});

describe('fileName and googleLink', () => {
  it('names the file after the event, without characters that break on a computer', () => {
    expect(fileName("Mum's night: dinner & drinks")).toBe('Mum s night dinner drinks');
    expect(fileName('  ')).toBe('Creston event');
  });
  it('fills in Google Calendar for a timed and an all day event', () => {
    const timed = new URL(
      googleLink({
        uid: 'x',
        title: 'Sunday Mass',
        start: new Date('2026-12-13T07:00:00Z'),
        location: 'Chapel',
      }),
    );
    expect(timed.hostname).toBe('calendar.google.com');
    expect(timed.searchParams.get('dates')).toBe('20261213T070000Z/20261213T080000Z');
    expect(timed.searchParams.get('location')).toBe('Chapel');
    const allDay = new URL(googleLink({ uid: 'y', title: 'Formal', start: new Date(), day: '2026-12-31' }));
    expect(allDay.searchParams.get('dates')).toBe('20261231/20270101');
  });
});

describe('outlookLink', () => {
  it('fills in Outlook for a university or work account and for Outlook.com', () => {
    const it1 = {
      uid: 'x',
      title: 'Sunday Mass',
      start: new Date('2026-12-13T07:00:00Z'),
      location: 'Chapel',
    };
    const work = new URL(outlookLink(it1, 'office'));
    expect(work.hostname).toBe('outlook.office.com');
    expect(work.searchParams.get('subject')).toBe('Sunday Mass');
    expect(work.searchParams.get('startdt')).toBe('2026-12-13T07:00:00.000Z');
    expect(work.searchParams.get('enddt')).toBe('2026-12-13T08:00:00.000Z');
    expect(new URL(outlookLink(it1, 'live')).hostname).toBe('outlook.live.com');
    const allDay = new URL(
      outlookLink({ uid: 'y', title: 'Formal', start: new Date(), day: '2026-12-31' }, 'live'),
    );
    expect(allDay.searchParams.get('allday')).toBe('true');
    expect(allDay.searchParams.get('enddt')).toBe('2027-01-01');
  });
});
