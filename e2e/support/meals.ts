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
  // As ask_for_guest does: the request and the counted guest together (migration 16).
  db.rpc.ask_for_guest = ({ on_date, meal, guest_name, diet }) => {
    const id = `req-${db.tables.requests!.length + 1}`;
    db.tables.requests!.push({ id, kind: 'guest', route_to: 'housekeeping', status: 'open' });
    db.tables.guest_meals!.push({
      id: `guest-${id}`,
      request_id: id,
      host_person_id: ME,
      on_date,
      meal,
      guests: 1,
      guest_names: guest_name,
      diet: diet ?? null,
      status: 'requested',
    });
    return id;
  };
  // As the trigger on requests does: withdrawing a guest request takes the guest off the count.
  db.after = (table, _method, rows) => {
    if (table !== 'requests') return;
    for (const r of rows)
      if (r.status === 'withdrawn')
        db.tables.guest_meals = db.tables.guest_meals!.filter((g) => g.request_id !== r.id);
  };
  return db;
}
