import { describe, expect, it } from 'vitest';
import {
  canChoose,
  canClear,
  closesAt,
  dayIn,
  isoWeekday,
  latestVersion,
  markFor,
  usualFor,
  mondayOf,
  type MealSettings,
  type PatternVersion,
} from './meals.ts';

// The seeded settings (doc 15 part 1). Dates in 2027: Wednesday 3 March is summer time in
// Sydney (+11), Wednesday 2 June is winter time (+10). The same cases as the database tests.
const seeded: MealSettings = {
  'college.timezone': 'Australia/Sydney',
  'meal.breakfast.closes': { days_before: 1, at: '20:00' },
  'meal.packed_lunch.closes': { days_before: 1, at: '20:00' },
  'meal.lunch.closes': { days_before: 0, at: '09:00' },
  'meal.dinner.closes': { days_before: 0, at: '09:00' },
};
const at = (iso: string) => new Date(iso);

describe('when a meal choice closes', () => {
  it('lunch and dinner close at 9am on the day, in Sydney summer time', () => {
    expect(closesAt(seeded, '2027-03-03', 'lunch', 'normal')?.toISOString()).toBe('2027-03-02T22:00:00.000Z');
    expect(closesAt(seeded, '2027-03-03', 'dinner', 'late')?.toISOString()).toBe('2027-03-02T22:00:00.000Z');
  });
  it('breakfast and packed lunch close at 8pm the night before', () => {
    expect(closesAt(seeded, '2027-03-04', 'breakfast', 'normal')?.toISOString()).toBe(
      '2027-03-03T09:00:00.000Z',
    );
    expect(closesAt(seeded, '2027-03-04', 'lunch', 'packed')?.toISOString()).toBe('2027-03-03T09:00:00.000Z');
  });
  it('follows Sydney time through daylight saving', () => {
    expect(closesAt(seeded, '2027-06-02', 'lunch', 'normal')?.toISOString()).toBe('2027-06-01T23:00:00.000Z');
  });
  it('a deadline stored as 1.0 days before is read as 1', () => {
    const s = { ...seeded, 'meal.breakfast.closes': { days_before: 1.0, at: '20:00' } };
    expect(closesAt(s, '2027-06-22', 'breakfast', 'normal')?.toISOString()).toBe('2027-06-21T10:00:00.000Z');
  });
  it('a missing or malformed deadline, or a missing time zone, means closed', () => {
    expect(
      closesAt({ ...seeded, 'meal.lunch.closes': undefined }, '2027-03-03', 'lunch', 'normal'),
    ).toBeNull();
    expect(
      closesAt(
        { ...seeded, 'meal.lunch.closes': { days_before: 9, at: '09:00' } },
        '2027-03-03',
        'lunch',
        'normal',
      ),
    ).toBeNull();
    expect(
      closesAt(
        { ...seeded, 'meal.lunch.closes': { days_before: 0, at: '9am' } },
        '2027-03-03',
        'lunch',
        'normal',
      ),
    ).toBeNull();
    expect(
      closesAt({ ...seeded, 'college.timezone': 'Mars/Olympus' }, '2027-03-03', 'lunch', 'normal'),
    ).toBeNull();
    expect(
      closesAt({ ...seeded, 'college.timezone': undefined }, '2027-03-03', 'lunch', 'normal'),
    ).toBeNull();
  });
});

describe('what she can still choose', () => {
  const morning = at('2027-03-02T21:30:00Z'); // 8:30am Wednesday 3 March, Sydney
  const tooLate = at('2027-03-02T22:00:00Z'); // 9:00am exactly

  it('a choice can be picked while it is open, and not from the moment it closes', () => {
    expect(canChoose(seeded, morning, '2027-03-03', 'lunch', 'normal')).toBe(true);
    expect(canChoose(seeded, tooLate, '2027-03-03', 'lunch', 'normal')).toBe(false);
  });
  it('a packed lunch for today closed last night, while normal lunch is still open', () => {
    expect(canChoose(seeded, morning, '2027-03-03', 'lunch', 'packed')).toBe(false);
    expect(canChoose(seeded, morning, '2027-03-03', 'lunch', null)).toBe(true);
  });
  it('"not eating" follows the normal deadline, as the database does, even if packed lunch closes later', () => {
    const s = { ...seeded, 'meal.packed_lunch.closes': { days_before: 0, at: '11:00' } };
    const ten = at('2027-03-02T23:00:00Z'); // 10am: normal lunch closed at 9, packed still open
    expect(canChoose(s, ten, '2027-03-03', 'lunch', 'packed')).toBe(true);
    expect(canChoose(s, ten, '2027-03-03', 'lunch', null)).toBe(false);
  });
  it('going back to the usual week needs every choice of the meal open', () => {
    expect(canClear(seeded, morning, '2027-03-03', 'lunch')).toBe(false);
    expect(canClear(seeded, morning, '2027-03-03', 'dinner')).toBe(true);
  });
  it('a meal with a missing deadline cannot be changed at all', () => {
    const s = { ...seeded, 'meal.dinner.closes': undefined };
    expect(canChoose(s, morning, '2027-03-03', 'dinner', null)).toBe(false);
  });
});

describe('what she is down for', () => {
  const usual: PatternVersion = {
    applies_from_date: '2027-03-01',
    applies_from_meal: 'breakfast',
    slots: [
      { weekday: 3, meal: 'lunch', variant: 'packed' },
      { weekday: 3, meal: 'dinner', variant: 'normal' },
    ],
  };

  it('nothing marked and no usual week means not eating', () => {
    expect(markFor([], [], '2027-03-03', 'lunch')).toEqual({ variant: null, source: 'none' });
  });
  it('her usual week answers when the day has no change', () => {
    expect(markFor([], [usual], '2027-03-03', 'lunch')).toEqual({ variant: 'packed', source: 'usual' });
    expect(markFor([], [usual], '2027-03-03', 'breakfast')).toEqual({ variant: null, source: 'usual' });
  });
  it('a change for that day wins over the usual week', () => {
    const o = [{ on_date: '2027-03-03', meal: 'dinner' as const, eating: false, variant: null }];
    expect(markFor(o, [usual], '2027-03-03', 'dinner')).toEqual({ variant: null, source: 'day' });
  });
  it('a new usual week starting at dinner counts for dinner, not for lunch the same day', () => {
    const newer: PatternVersion = {
      applies_from_date: '2027-03-03',
      applies_from_meal: 'dinner',
      slots: [{ weekday: 3, meal: 'dinner', variant: 'late' }],
    };
    expect(markFor([], [usual, newer], '2027-03-03', 'lunch').variant).toBe('packed');
    expect(markFor([], [usual, newer], '2027-03-03', 'dinner').variant).toBe('late');
  });
});

describe('calendar helpers', () => {
  it('weeks start on Monday, and weekdays count Monday as 1', () => {
    expect(isoWeekday('2027-03-03')).toBe(3);
    expect(isoWeekday('2027-03-07')).toBe(7);
    expect(mondayOf('2027-03-07')).toBe('2027-03-01');
  });
  it('today is the Sydney day, not the UTC day', () => {
    expect(dayIn(at('2027-03-02T21:30:00Z'), 'Australia/Sydney')).toBe('2027-03-03');
  });
});

describe('her usual week on screen', () => {
  const v = (
    date: string,
    meal: 'breakfast' | 'lunch' | 'dinner',
    variant: 'normal' | 'late',
  ): PatternVersion => ({
    applies_from_date: date,
    applies_from_meal: meal,
    slots: [{ weekday: 3, meal: 'dinner', variant }],
  });
  it('the usual week shown is the latest saved, even one not started yet', () => {
    const older = v('2027-03-01', 'dinner', 'normal');
    const newer = v('2027-03-03', 'breakfast', 'late');
    const sameDayLater = v('2027-03-03', 'dinner', 'normal');
    expect(latestVersion([newer, older])).toBe(newer);
    expect(latestVersion([older, sameDayLater, newer])).toBe(sameDayLater);
    expect(latestVersion([])).toBeNull();
  });
  it('a meal missing from the usual week means not eating', () => {
    const w = v('2027-03-01', 'breakfast', 'late');
    expect(usualFor(w, 3, 'dinner')).toBe('late');
    expect(usualFor(w, 3, 'lunch')).toBeNull();
    expect(usualFor(null, 3, 'dinner')).toBeNull();
  });
});
