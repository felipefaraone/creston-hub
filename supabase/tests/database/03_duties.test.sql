-- Duties, chores and corridors. All rows are invented.
begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

insert into public.people (id, full_name) values
  ('00000000-0000-4000-8000-000000000001', 'Test Resident One');

select enum_has_labels('public', 'corridor_colour', array['yellow', 'red', 'blue'],
  'A corridor colour is yellow, red or blue, never a hex value');

select set_eq(
  $$ select key from public.duty_types $$,
  array['reception', 'night_phone', 'kitchen_shift', 'cake'],
  'The confirmed duty types exist: reception, night phone, kitchen shift, birthday cake'
);

select throws_ok(
  $$ insert into public.assignments (duty_type_id, on_date)
     select id, '2027-03-01' from public.duty_types where key = 'reception' $$,
  '23502', null,
  'A duty must have exactly one person'
);

insert into public.assignments (duty_type_id, person_id, on_date, starts_at, ends_at)
  select id, '00000000-0000-4000-8000-000000000001', '2027-03-01', '18:00', '19:00'
  from public.duty_types where key = 'reception';

select throws_ok(
  $$ insert into public.assignments (duty_type_id, person_id, on_date, starts_at, ends_at)
     select id, '00000000-0000-4000-8000-000000000001', '2027-03-01', '18:00', '19:00'
     from public.duty_types where key = 'reception' $$,
  '23505', null,
  'The same duty cannot be given to the same person twice for the same time'
);

select throws_ok(
  $$ insert into public.assignments (duty_type_id, person_id, on_date, starts_at, ends_at)
     select id, '00000000-0000-4000-8000-000000000001', '2027-03-02', '19:00', '18:00'
     from public.duty_types where key = 'reception' $$,
  '23514', null,
  'A duty cannot end before it starts'
);

insert into public.chores (person_id, title, starts_on, ends_on)
  values ('00000000-0000-4000-8000-000000000001', 'Common room tidy', '2027-02-15', '2027-05-15');

select throws_ok(
  $$ insert into public.chores (person_id, title, starts_on, ends_on)
     values ('00000000-0000-4000-8000-000000000001', 'Laundry room tidy', '2027-04-01', '2027-06-30') $$,
  '23P01', null,
  'A resident has one standing chore at a time'
);

select lives_ok(
  $$ insert into public.chores (person_id, title, starts_on, ends_on)
     values ('00000000-0000-4000-8000-000000000001', 'Laundry room tidy', '2027-05-16', '2027-08-30') $$,
  'A new chore can follow when the previous one ends'
);

select * from finish();
rollback;
