import type { Page } from '@playwright/test';
import { RESIDENT, signedIn } from './supabase.ts';
import { openedFromHomeScreen } from './device.ts';
import { fakeDb, servePostgrest, type FakeDb } from './postgrest.ts';

// The resident meals fixture: the clock is fixed at 8:30am on Wednesday 3 March 2027, Sydney
// summer time. Lunch and dinner are open until 9am; breakfast and packed lunch for today closed
// last night. Invented data only.

export const ME = RESIDENT.person.id;
export const NOW = new Date('2027-03-02T21:30:00Z');

export const settings = [
  { key: 'college.timezone', value: 'Australia/Sydney' },
  { key: 'meal.breakfast.closes', value: { days_before: 1, at: '20:00' } },
  { key: 'meal.packed_lunch.closes', value: { days_before: 1, at: '20:00' } },
  { key: 'meal.lunch.closes', value: { days_before: 0, at: '09:00' } },
  { key: 'meal.dinner.closes', value: { days_before: 0, at: '09:00' } },
  { key: 'guest.notice_days', value: 1 },
];

// Her usual week: everything in the dining room, late dinner on Wednesdays.
function usualWeek() {
  const slots = [];
  for (let wd = 1; wd <= 7; wd++)
    for (const meal of ['breakfast', 'lunch', 'dinner'])
      slots.push({ weekday: wd, meal, variant: wd === 3 && meal === 'dinner' ? 'late' : 'normal' });
  return { person_id: ME, applies_from_date: '2027-03-01', applies_from_meal: 'breakfast', slots };
}

export async function openAt(page: Page, db: FakeDb, path: string, now: Date = NOW) {
  await openedFromHomeScreen(page);
  await page.clock.setFixedTime(now);
  await signedIn(page);
  await servePostgrest(page, db);
  await page.goto(path);
}

export const openMeals = (page: Page, db: FakeDb) => openAt(page, db, '/meals');

export function freshDb(extra: Partial<Record<string, Record<string, unknown>[]>> = {}): FakeDb {
  const db = fakeDb({
    settings,
    meal_overrides: [],
    meal_patterns: [usualWeek()],
    absences: [],
    guest_meals: [],
    requests: [],
    ...extra,
  } as Record<string, Record<string, unknown>[]>);
  db.rpc.set_my_usual_week = ({ slots }) => {
    db.tables.meal_patterns!.push({
      person_id: ME,
      applies_from_date: '2027-03-03',
      applies_from_meal: 'lunch',
      slots,
    });
    return [{ starts_date: '2027-03-03', starts_meal: 'lunch' }];
  };
  return db;
}
