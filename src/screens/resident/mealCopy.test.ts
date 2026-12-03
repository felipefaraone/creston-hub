import { describe, expect, it } from 'vitest';
import { deadlineSentences, openTodayHeadline, untilWords } from './mealCopy.ts';
import type { MealSettings } from '../../lib/meals.ts';

const seeded: MealSettings = {
  'college.timezone': 'Australia/Sydney',
  'meal.breakfast.closes': { days_before: 1, at: '20:00' },
  'meal.packed_lunch.closes': { days_before: 1, at: '20:00' },
  'meal.lunch.closes': { days_before: 0, at: '09:00' },
  'meal.dinner.closes': { days_before: 0, at: '09:00' },
};
const Z = 'Australia/Sydney';

describe('meal copy comes from settings, never written in', () => {
  it('the deadlines sentence reads the seeded settings', () => {
    expect(deadlineSentences(seeded)).toBe(
      'Lunch and dinner close at 9am on the day. Breakfast and a packed lunch close at 8pm the night before.',
    );
  });
  it('a changed deadline changes the sentence', () => {
    expect(deadlineSentences({ ...seeded, 'meal.dinner.closes': { days_before: 0, at: '14:30' } })).toBe(
      'Lunch closes at 9am on the day. Dinner closes at 2:30pm on the day. Breakfast and a packed lunch close at 8pm the night before.',
    );
  });
  it('a missing deadline is left out of the sentence', () => {
    expect(deadlineSentences({ ...seeded, 'meal.breakfast.closes': undefined })).toBe(
      'Lunch and dinner close at 9am on the day. A packed lunch closes at 8pm the night before.',
    );
  });
  it('the headline counts the meals still open today', () => {
    // Wednesday 3 March 2027, Sydney summer time (+11).
    expect(openTodayHeadline(seeded, new Date('2027-03-02T19:00:00Z'), '2027-03-03')).toBe(
      'Two meals still open today.',
    );
    expect(openTodayHeadline(seeded, new Date('2027-03-02T22:00:00Z'), '2027-03-03')).toBe(
      'Today is closed.',
    );
  });
  it('an option says until when it can be picked', () => {
    const now = new Date('2027-03-02T19:00:00Z'); // 6am Wednesday
    expect(untilWords(seeded, now, '2027-03-03', 'lunch', 'normal', Z)).toBe('until 9am today');
    expect(untilWords(seeded, now, '2027-03-04', 'breakfast', 'normal', Z)).toBe('until 8pm today');
    expect(untilWords(seeded, now, '2027-03-05', 'lunch', 'normal', Z)).toBe('until 9am Fri');
    expect(untilWords(seeded, now, '2027-03-04', 'lunch', 'normal', Z)).toBe('until 9am tomorrow');
  });
});
