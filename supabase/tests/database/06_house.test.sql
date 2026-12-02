-- Notices, events, laundry, notifications, payments boundary and the audit log.
begin;
create extension if not exists pgtap with schema extensions;
select plan(15);

insert into public.people (id, full_name) values
  ('00000000-0000-4000-8000-000000000001', 'Test Resident One'),
  ('00000000-0000-4000-8000-000000000002', 'Test Resident Two');
insert into auth.users (id) values ('00000000-0000-4000-8000-0000000000a1');
insert into public.accounts (id, kind, person_id)
  values ('00000000-0000-4000-8000-0000000000a1', 'resident', '00000000-0000-4000-8000-000000000001');

-- ---- notices -------------------------------------------------------------------

select throws_ok(
  $$ insert into public.notices (title) values ('Test notice') $$,
  '23502', null,
  'A notice cannot be saved without an expiry date'
);

select throws_ok(
  $$ insert into public.notices (title, published_at, expires_at)
     values ('Test notice', '2027-03-03 10:00+11', '2027-03-02 10:00+11') $$,
  '23514', null,
  'A notice cannot expire before it is published'
);

-- ---- events --------------------------------------------------------------------

insert into public.events (id, title, starts_at)
  values ('00000000-0000-4000-8000-0000000000e1', 'Test formal dinner', '2027-03-20 18:00+11');
insert into public.rsvps (event_id, person_id, response)
  values ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-000000000001', 'yes');

select throws_ok(
  $$ insert into public.rsvps (event_id, person_id, response)
     values ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-000000000001', 'no') $$,
  '23505', null,
  'A resident has one answer per event'
);

select throws_ok(
  $$ insert into public.events (title, starts_at, source) values ('Test import', '2027-03-21 10:00+11', 'google') $$,
  '23514', null,
  'An event imported from Google Calendar carries its calendar id, so the hourly import cannot duplicate it'
);

-- ---- laundry -------------------------------------------------------------------

insert into public.laundry_bookings (person_id, machine, on_date, starts_at, ends_at)
  values ('00000000-0000-4000-8000-000000000001', 'washer', '2027-03-03', '08:00', '09:00');

select throws_ok(
  $$ insert into public.laundry_bookings (person_id, machine, on_date, starts_at, ends_at)
     values ('00000000-0000-4000-8000-000000000002', 'washer', '2027-03-03', '08:30', '09:30') $$,
  '23P01', null,
  'Two bookings cannot overlap on the same machine'
);

select lives_ok(
  $$ insert into public.laundry_bookings (person_id, machine, on_date, starts_at, ends_at)
     values ('00000000-0000-4000-8000-000000000002', 'dryer', '2027-03-03', '08:30', '09:30') $$,
  'The washer and the dryer are booked separately'
);

select throws_ok(
  $$ insert into public.laundry_bookings (person_id, machine, on_date, starts_at, ends_at)
     values ('00000000-0000-4000-8000-000000000002', 'washer', '2027-03-03', '10:00', '12:00') $$,
  '23514', null,
  'A laundry booking is at most three half hour slots'
);

select throws_ok(
  $$ insert into public.laundry_bookings (person_id, machine, on_date, starts_at, ends_at)
     values ('00000000-0000-4000-8000-000000000002', 'washer', '2027-03-03', '10:15', '10:45') $$,
  '23514', null,
  'Laundry slots start and end on the half hour'
);

select throws_ok(
  $$ insert into public.laundry_bookings (person_id, machine, on_date, starts_at, ends_at)
     values ('00000000-0000-4000-8000-000000000002', 'washer', '2027-03-03', '22:00', '23:00') $$,
  '23514', null,
  'Laundry cannot be booked outside the opening hours in settings'
);

-- ---- notifications ---------------------------------------------------------------

select throws_ok(
  $$ insert into public.notification_prefs (account_id, kind, enabled)
     values ('00000000-0000-4000-8000-0000000000a1', 'meal_reminder', false) $$,
  '23514', null,
  'An always on notification cannot be switched off'
);

select lives_ok(
  $$ insert into public.notification_prefs (account_id, kind, enabled)
     values ('00000000-0000-4000-8000-0000000000a1', 'cover_requested', false) $$,
  'Other residents'' cover requests can be switched off'
);

-- ---- hard boundary 2: no payments ----------------------------------------------

select is_empty(
  $$ select table_name || '.' || column_name from information_schema.columns
     where table_schema = 'public'
       and column_name ~* '(amount|price|payment|card|fee|invoice|bank|bsb|cents|balance|payid)' $$,
  'No table has a payment, amount or card column'
);

-- ---- audit log ---------------------------------------------------------------------

insert into public.guides (slug, title, review_due_on) values ('test-guide', 'Test guide', '2027-06-01');

select ok(
  exists (select 1 from public.audit_log where table_name = 'guides' and action = 'insert'),
  'Guide edits are written to the audit log'
);

select throws_ok(
  $$ update public.audit_log set table_name = 'changed' $$,
  '42501', null,
  'Audit entries cannot be changed'
);

select throws_ok(
  $$ delete from public.audit_log where table_name = 'guides' $$,
  '42501', null,
  'Recent audit entries cannot be deleted'
);

select * from finish();
rollback;
