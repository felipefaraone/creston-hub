import type { FakeDb } from './postgrest.ts';
import { RESIDENT } from './supabase.ts';
import { freshDb, ME } from './meals.ts';

// Duties and requests, same fixed clock as the meals tests: 8:30am on Wednesday 3 March 2027.
// Ana (signed in) is on reception today 10am to 11am and on a kitchen shift on Friday. Bea has
// the night phone tonight. Cleo needs cover for her reception on Thursday. Invented data only.

export const TYPES = [
  { id: 't-rec', key: 'reception', name: 'Reception', confirmed_by: 'admin', sort: 1 },
  { id: 't-night', key: 'night_phone', name: 'Night phone', confirmed_by: 'admin', sort: 2 },
  { id: 't-kitchen', key: 'kitchen_shift', name: 'Kitchen shift', confirmed_by: 'housekeeping', sort: 3 },
];

export const PEOPLE = [
  { id: ME, full_name: 'Ana Test', nickname: null, active: true },
  { id: 'p-bea', full_name: 'Bea Test', nickname: null, active: true },
  { id: 'p-cleo', full_name: 'Cleo Test', nickname: null, active: true },
  { id: 'p-office', full_name: 'Olive Office', nickname: null, active: true },
  { id: 'p-hk', full_name: 'Hana Keeper', nickname: null, active: true },
];

export const ACCOUNTS = [
  { id: RESIDENT.id, kind: 'resident', person_id: ME },
  { id: 'a-bea', kind: 'resident', person_id: 'p-bea' },
  { id: 'a-cleo', kind: 'resident', person_id: 'p-cleo' },
  { id: 'a-office', kind: 'admin', person_id: 'p-office' },
  { id: 'a-hk', kind: 'housekeeping', person_id: 'p-hk' },
];

const published = '2027-02-20T00:00:00Z';
export const DUTIES = [
  {
    id: 'd-ana-rec',
    duty_type_id: 't-rec',
    person_id: ME,
    on_date: '2027-03-03',
    starts_at: '10:00:00',
    ends_at: '11:00:00',
    published_at: published,
  },
  {
    id: 'd-ana-kitchen',
    duty_type_id: 't-kitchen',
    person_id: ME,
    on_date: '2027-03-05',
    starts_at: '16:00:00',
    ends_at: '18:00:00',
    published_at: published,
  },
  {
    id: 'd-bea-night',
    duty_type_id: 't-night',
    person_id: 'p-bea',
    on_date: '2027-03-03',
    starts_at: null,
    ends_at: null,
    published_at: published,
  },
  {
    id: 'd-cleo-rec',
    duty_type_id: 't-rec',
    person_id: 'p-cleo',
    on_date: '2027-03-04',
    starts_at: '14:00:00',
    ends_at: '15:00:00',
    published_at: published,
  },
];

export const request = (over: Record<string, unknown>) => ({
  id: 'r-x',
  kind: 'message',
  status: 'open',
  subject: 'Test',
  body: null,
  route_to: 'admin',
  created_by: RESIDENT.id,
  about_person_id: null,
  assignment_id: null,
  covered_by_person_id: null,
  owner: null,
  created_at: '2027-03-02T00:00:00Z',
  closed_at: null,
  ...over,
});

export const CLEO_COVER = request({
  id: 'r-cleo-cover',
  kind: 'cover',
  subject: 'Cover for Reception, Thursday 4 March, 2pm to 3pm',
  created_by: 'a-cleo',
  assignment_id: 'd-cleo-rec',
});

export function dutyDb(extra: Partial<Record<string, Record<string, unknown>[]>> = {}): FakeDb {
  // A deep copy, so one test's writes never reach the next.
  const db = freshDb(
    structuredClone({
      duty_types: TYPES,
      people: PEOPLE,
      accounts: ACCOUNTS,
      assignments: DUTIES,
      requests: [CLEO_COVER],
      request_messages: [],
      chores: [
        {
          id: 'c-ana',
          person_id: ME,
          title: 'Tidy the common room',
          starts_on: '2027-02-15',
          ends_on: '2027-06-30',
        },
      ],
      notifications: [],
      ...extra,
    }),
  );
  db.tables.settings = structuredClone(db.tables.settings!);
  // As offer_cover does: the request is offered, and no longer open to the rest of the house.
  db.rpc.offer_cover = ({ request: id }) => {
    const r = db.tables.requests!.find((x) => x.id === id)!;
    Object.assign(r, { status: 'offered', covered_by_person_id: ME });
    return null;
  };
  db.rpc.confirm_cover = ({ request: id }) => {
    const r = db.tables.requests!.find((x) => x.id === id)!;
    const d = db.tables.assignments!.find((x) => x.id === r.assignment_id)!;
    d.person_id = r.covered_by_person_id;
    Object.assign(r, { status: 'done', closed_at: '2027-03-02T21:31:00Z' });
    return null;
  };
  return db;
}

export const OFFICE = {
  id: 'a-office',
  kind: 'admin',
  person: { id: 'p-office', full_name: 'Olive Office', nickname: null, corridor: null },
};
export const KEEPER = {
  id: 'a-hk',
  kind: 'housekeeping',
  person: { id: 'p-hk', full_name: 'Hana Keeper', nickname: null, corridor: null },
};
