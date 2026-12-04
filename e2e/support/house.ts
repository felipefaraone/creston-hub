import type { FakeDb } from './postgrest.ts';
import { RESIDENT } from './supabase.ts';
import { ME } from './meals.ts';
import { dutyDb, PEOPLE, ACCOUNTS } from './duties.ts';

// The house, same fixed clock: 8:30am on Wednesday 3 March 2027. Ana lives on North Wing (blue)
// whose tutor is Tess; Dee is the dean; it is Bea's birthday today and Cleo's on 10 March. A
// notice is up, a formal dinner is on Friday, and Bea has the washer at 10am today. Invented.

const corridorOf: Record<string, string> = { [ME]: 'c-north', 'p-tess': 'c-north' };
const birthday: Record<string, [number, number]> = { 'p-bea': [3, 3], 'p-cleo': [10, 3] };

export function houseDb(extra: Partial<Record<string, Record<string, unknown>[]>> = {}): FakeDb {
  const people = [
    ...PEOPLE,
    { id: 'p-tess', full_name: 'Tess Tutor', nickname: null, active: true },
    { id: 'p-dee', full_name: 'Dee Dean', nickname: null, active: true },
  ].map((p) => ({
    ...p,
    corridor_id: corridorOf[p.id] ?? null,
    birthday_day: birthday[p.id]?.[0] ?? null,
    birthday_month: birthday[p.id]?.[1] ?? null,
  }));
  const db = dutyDb({
    people,
    accounts: [
      ...ACCOUNTS,
      { id: 'a-tess', kind: 'resident', person_id: 'p-tess' },
      { id: 'a-dee', kind: 'admin', person_id: 'p-dee' },
    ],
    corridors: [
      { id: 'c-north', name: 'North Wing', colour: 'blue' },
      { id: 'c-south', name: 'South Wing', colour: 'red' },
    ],
    roles: [
      { id: 'r-tutor', key: 'tutor', label: 'Resident tutor' },
      { id: 'r-dean', key: 'dean', label: 'Dean of College' },
    ],
    person_roles: [
      { person_id: 'p-tess', role_id: 'r-tutor' },
      { person_id: 'p-dee', role_id: 'r-dean' },
    ],
    guides: [
      {
        id: 'g-print',
        slug: 'printing',
        title: 'Set up the printer',
        body_md: 'Add it on your laptop.',
        category: null,
        review_due_on: '2027-06-01',
        settling_task: true,
        sort: 1,
        updated_at: '2027-02-20T00:00:00Z',
      },
      {
        id: 'g-meals',
        slug: 'meals',
        title: 'Set your usual week',
        body_md: 'Under Meals.',
        category: null,
        review_due_on: '2027-06-01',
        settling_task: true,
        sort: 2,
        updated_at: '2027-02-20T00:00:00Z',
      },
      {
        id: 'g-doors',
        slug: 'doors',
        title: 'Doors and the night phone',
        body_md: 'The doors close at 10:30pm.\n\n- Ring the night phone\n- Never reception',
        category: 'Living here',
        review_due_on: '2027-01-01',
        settling_task: false,
        sort: 3,
        updated_at: '2026-11-01T00:00:00Z',
      },
    ],
    guide_ticks: [{ guide_id: 'g-print', person_id: ME }],
    laundry_bookings: [
      {
        id: 'l-bea',
        person_id: 'p-bea',
        machine: 'washer',
        on_date: '2027-03-03',
        starts_at: '10:00:00',
        ends_at: '11:00:00',
      },
    ],
    notices: [
      {
        id: 'n-water',
        title: 'Hot water off on Thursday',
        body: 'Between 7am and 11am.',
        important: true,
        published_at: '2027-03-01T00:00:00Z',
        expires_at: '2027-03-05T00:00:00Z',
        created_by: 'a-office',
      },
      {
        id: 'n-old',
        title: 'An old notice',
        body: '',
        important: false,
        published_at: '2027-02-01T00:00:00Z',
        expires_at: '2027-02-10T00:00:00Z',
        created_by: 'a-office',
      },
    ],
    notice_reads: [],
    events: [
      {
        id: 'e-formal',
        title: 'Formal dinner',
        details: 'Attendance expected.',
        location: 'Dining room',
        starts_at: '2027-03-05T07:00:00Z',
        ends_at: null,
        rsvp_required: true,
        source: 'app',
        created_by: 'a-office',
      },
    ],
    rsvps: [],
    ...extra,
  });
  db.tables.settings = [
    ...db.tables.settings!,
    { key: 'laundry.opens', value: '07:00' },
    { key: 'laundry.closes', value: '22:30' },
    { key: 'laundry.max_days_ahead', value: 7 },
    { key: 'laundry.max_future_bookings', value: 4 },
  ];
  db.tables.duty_types = [
    ...db.tables.duty_types!,
    { id: 't-cake', key: 'cake', name: 'Birthday cake', confirmed_by: 'admin', sort: 4 },
  ];
  db.rpc.take_cake = ({ birthday_person }) => {
    db.tables.assignments!.push({
      id: 'cake-new',
      duty_type_id: 't-cake',
      person_id: ME,
      on_date: '2027-03-10',
      starts_at: null,
      ends_at: null,
      about_person_id: birthday_person,
      published_at: '2027-03-02T21:30:00Z',
    });
    return 'cake-new';
  };
  return db;
}

export { RESIDENT };
