import { describe, expect, it } from 'vitest';
import { countDay, neverSetUp, residentMark, type KitchenData } from './kitchenData.ts';
import { cookTodayLede, housekeepingTodayLede } from './kitchenCopy.ts';

const settings = {
  'college.timezone': 'Australia/Sydney',
  'meal.breakfast.closes': { days_before: 1, at: '20:00' },
  'meal.packed_lunch.closes': { days_before: 1, at: '20:00' },
  'meal.lunch.closes': { days_before: 0, at: '09:00' },
  'meal.dinner.closes': { days_before: 0, at: '09:00' },
};
const allWeek = (variantForWed: 'normal' | 'late') =>
  [1, 2, 3, 4, 5, 6, 7].flatMap((wd) =>
    (['breakfast', 'lunch', 'dinner'] as const).map((meal) => ({
      weekday: wd,
      meal,
      variant: wd === 3 && meal === 'dinner' ? variantForWed : ('normal' as const),
    })),
  );

// Wednesday 3 March 2027. A eats everything, late dinner on Wednesdays. B has a usual week but
// skips lunch today. C has never set up anything. Two guests at dinner, one declined is not loaded.
const data: KitchenData = {
  settings,
  today: '2027-03-03',
  residents: [
    { id: 'A', full_name: 'Ana Test', nickname: null, diets: ['halal'] },
    { id: 'B', full_name: 'Bea Test', nickname: null, diets: [] },
    { id: 'C', full_name: 'Cleo Test', nickname: null, diets: [] },
  ],
  overrides: [
    {
      person_id: 'B',
      on_date: '2027-03-03',
      meal: 'lunch',
      eating: false,
      variant: null,
      changed_by: null,
      absence_id: null,
    },
  ],
  versions: [
    {
      person_id: 'A',
      applies_from_date: '2027-03-01',
      applies_from_meal: 'breakfast',
      slots: allWeek('late'),
    },
    {
      person_id: 'B',
      applies_from_date: '2027-03-01',
      applies_from_meal: 'breakfast',
      slots: allWeek('normal'),
    },
  ],
  guests: [
    {
      id: 'g',
      request_id: 'r',
      host_person_id: 'A',
      on_date: '2027-03-03',
      meal: 'dinner',
      guests: 2,
      guest_names: 'Two friends',
      status: 'requested',
    },
    // Tomorrow's guest is not in today's count.
    {
      id: 'g2',
      request_id: 'r2',
      host_person_id: 'B',
      on_date: '2027-03-04',
      meal: 'lunch',
      guests: 1,
      guest_names: 'Tomorrow Friend',
      status: 'confirmed',
    },
  ],
  absences: null,
};

describe('the kitchen count', () => {
  it('counts residents by meal and choice, with guests in the dining room', () => {
    expect(countDay(data, '2027-03-03')).toEqual({
      breakfast: { normal: 2, alt: 0, guests: 0 },
      lunch: { normal: 1, alt: 0, guests: 0 },
      dinner: { normal: 1, alt: 1, guests: 2 },
    });
  });
  it('a guest counts on her own day only', () => {
    expect(countDay(data, '2027-03-04').lunch.guests).toBe(1);
    expect(countDay(data, '2027-03-04').dinner.guests).toBe(0);
  });
  it("uses each resident's own marks only", () => {
    expect(residentMark(data, 'A', '2027-03-03', 'lunch')).toBe('normal');
    expect(residentMark(data, 'B', '2027-03-03', 'lunch')).toBeNull();
    expect(residentMark(data, 'C', '2027-03-03', 'dinner')).toBeNull();
  });
  it('someone with no usual week and nothing marked is flagged as never set up', () => {
    expect(neverSetUp(data, '2027-03-03').map((r) => r.id)).toEqual(['C']);
  });
});

describe('deadline words for housekeeping and the cook', () => {
  const Z = 'Australia/Sydney';
  it('before 9am, lunch and dinner are still open, with minutes left', () => {
    const now = new Date('2027-03-02T21:30:00Z'); // 8:30am
    expect(housekeepingTodayLede(settings, now, '2027-03-03', Z)).toBe(
      'Lunch and dinner close at 9am, in 30 minutes. Residents can still change until then.',
    );
    expect(cookTodayLede(settings, now, '2027-03-03', Z)).toBe(
      'Lunch and dinner close at 9am, in 30 minutes. Names can change until then.',
    );
  });
  it('early in the morning the minutes are left out', () => {
    const now = new Date('2027-03-02T17:00:00Z'); // 4am
    expect(cookTodayLede(settings, now, '2027-03-03', Z)).toBe(
      'Lunch and dinner close at 9am. Names can change until then.',
    );
  });
  it('after 9am the day is final', () => {
    const now = new Date('2027-03-02T22:00:00Z');
    expect(housekeepingTodayLede(settings, now, '2027-03-03', Z)).toBe(
      "Today's meals have closed. The names are final unless you change one.",
    );
    expect(cookTodayLede(settings, now, '2027-03-03', Z)).toBe("Closed. Today's names are final.");
  });
});
