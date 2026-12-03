import { describe, expect, it } from 'vitest';
import { addMonths, clockWords, dayRange, longDate, monthCells, niceDay, shortDate } from './dates.ts';

describe('day words', () => {
  it('names days as the prototype does', () => {
    expect(niceDay('2027-03-03')).toBe('Wed 3 Mar');
    expect(shortDate('2027-02-16')).toBe('16 Feb');
    expect(longDate('2027-02-15')).toBe('Monday 15 February');
    expect(dayRange('2027-03-03', '2027-03-05')).toBe('Wed 3 Mar to Fri 5 Mar');
    expect(dayRange('2027-03-03', '2027-03-03')).toBe('Wed 3 Mar');
  });
  it('says times the way the reminder does', () => {
    expect(clockWords('09:00')).toBe('9am');
    expect(clockWords('20:00')).toBe('8pm');
    expect(clockWords('20:30')).toBe('8:30pm');
    expect(clockWords('00:00')).toBe('midnight');
    expect(clockWords('12:00')).toBe('midday');
  });
});

describe('month calendar', () => {
  it('always has six rows, Monday first', () => {
    const cells = monthCells('2027-02'); // 1 Feb 2027 is a Monday
    expect(cells).toHaveLength(42);
    expect(cells[0]).toBe('2027-02-01');
    expect(cells.filter(Boolean)).toHaveLength(28);
    const march = monthCells('2027-03');
    expect(march[0]).toBe('2027-03-01');
    expect(monthCells('2026-11')[6]).toBe('2026-11-01'); // a Sunday
  });
  it('moves across years', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2027-01', -1)).toBe('2026-12');
  });
});
