import type { Page } from '@playwright/test';
import { signedIn } from './supabase.ts';
import { openedFromHomeScreen } from './device.ts';
import { fakeDb, servePostgrest, type FakeDb } from './postgrest.ts';
import { NOW, settings } from './meals.ts';

// Housekeeping and the cook, same fixed clock as the resident tests: 8:30am on Wednesday
// 3 March 2027. Three residents (invented): Ana eats everything with late dinner on Wednesdays
// and is halal; Bea skips lunch today; Cleo has never set up her meals. Ana's friend comes to
// dinner today. Dee has left and is never counted.

const person = (id: string, full_name: string, active = true) => ({
  kind: 'resident',
  person: { id, full_name, nickname: null, active },
});

const week = (lateWed: boolean) =>
  [1, 2, 3, 4, 5, 6, 7].flatMap((wd) =>
    ['breakfast', 'lunch', 'dinner'].map((meal) => ({
      weekday: wd,
      meal,
      variant: lateWed && wd === 3 && meal === 'dinner' ? 'late' : 'normal',
    })),
  );

export const HOUSEKEEPING = {
  id: '20000000-0000-4000-8000-000000000001',
  kind: 'housekeeping',
  person: { id: 'p-hk', full_name: 'Hana Keeper', nickname: null, corridor: null },
};
export const COOK = {
  ...HOUSEKEEPING,
  kind: 'cook',
  person: { ...HOUSEKEEPING.person, full_name: 'Cora Cook' },
};

export function kitchenDb(): FakeDb {
  return fakeDb({
    settings,
    accounts: [
      person('p-ana', 'Ana Test'),
      person('p-bea', 'Bea Test'),
      person('p-cleo', 'Cleo Test'),
      person('p-dee', 'Dee Left', false),
    ],
    meal_overrides: [
      {
        person_id: 'p-bea',
        on_date: '2027-03-03',
        meal: 'lunch',
        eating: false,
        variant: null,
        changed_by: null,
        absence_id: null,
      },
    ],
    meal_patterns: [
      {
        person_id: 'p-ana',
        applies_from_date: '2027-03-01',
        applies_from_meal: 'breakfast',
        slots: week(true),
      },
      {
        person_id: 'p-bea',
        applies_from_date: '2027-03-01',
        applies_from_meal: 'breakfast',
        slots: week(false),
      },
      {
        person_id: 'p-dee',
        applies_from_date: '2027-03-01',
        applies_from_meal: 'breakfast',
        slots: week(false),
      },
    ],
    person_diets: [{ person_id: 'p-ana', diet: 'halal' }],
    guest_meals: [
      {
        id: 'g1',
        request_id: 'r1',
        host_person_id: 'p-ana',
        on_date: '2027-03-03',
        meal: 'dinner',
        guests: 1,
        guest_names: 'Maria Test',
        status: 'requested',
      },
    ],
    absences: [{ id: 'a1', person_id: 'p-bea', starts_on: '2027-03-06', ends_on: '2027-03-07' }],
  });
}

export async function openAs(page: Page, account: object, db: FakeDb, path: string) {
  await openedFromHomeScreen(page);
  await page.clock.setFixedTime(NOW);
  await signedIn(page, account);
  await servePostgrest(page, db);
  await page.goto(path);
}
