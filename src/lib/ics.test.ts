import { describe, expect, it } from 'vitest';
import { icsText } from './ics.ts';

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
