-- People, private details and logins. All rows are invented.
begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-0000000000a2'),
  ('00000000-0000-4000-8000-0000000000a3'),
  ('00000000-0000-4000-8000-0000000000a4');

insert into public.people (id, full_name) values
  ('00000000-0000-4000-8000-000000000001', 'Test Resident One'),
  ('00000000-0000-4000-8000-000000000002', 'Test Resident Two');

-- Birthday: day and month, never a year.
select hasnt_column('public', 'people', 'birthday_year', 'A birthday has no year');
select hasnt_column('public', 'people', 'date_of_birth', 'No date of birth is held');

select lives_ok(
  $$ update public.people set birthday_day = 29, birthday_month = 2 where id = '00000000-0000-4000-8000-000000000001' $$,
  'A birthday on 29 February is accepted'
);

select throws_ok(
  $$ update public.people set birthday_day = 31, birthday_month = 4 where id = '00000000-0000-4000-8000-000000000001' $$,
  '23514', null,
  'A birthday on 31 April is refused'
);

select throws_ok(
  $$ update public.people set birthday_day = 5, birthday_month = null where id = '00000000-0000-4000-8000-000000000001' $$,
  '23514', null,
  'A birthday needs both a day and a month'
);

-- Private details (S1).
select hasnt_column('public', 'people', 'room', 'The room is not on the shared directory row');
select hasnt_column('public', 'people', 'mobile', 'The mobile is not on the shared directory row');

select col_default_is('public', 'person_details', 'under18', 'false', 'The under 18 flag exists and defaults to no');

select lives_ok(
  $$ insert into public.person_details (person_id, mobile) values ('00000000-0000-4000-8000-000000000001', '+61400000001') $$,
  'An Australian mobile in international form is accepted'
);

select throws_ok(
  $$ insert into public.person_details (person_id, mobile) values ('00000000-0000-4000-8000-000000000002', '+15551234567') $$,
  '23514', null,
  'A mobile number must be an Australian mobile'
);

-- Logins.
select throws_ok(
  $$ insert into public.accounts (id, kind) values ('00000000-0000-4000-8000-0000000000a1', 'resident') $$,
  '23514', null,
  'A resident login must belong to a person'
);

select throws_ok(
  $$ insert into public.accounts (id, kind, person_id)
     values ('00000000-0000-4000-8000-0000000000a1', 'committee', '00000000-0000-4000-8000-000000000001') $$,
  '23514', null,
  'The House Committee login belongs to no single person'
);

insert into public.accounts (id, kind) values ('00000000-0000-4000-8000-0000000000a3', 'committee');
select throws_ok(
  $$ insert into public.accounts (id, kind) values ('00000000-0000-4000-8000-0000000000a4', 'committee') $$,
  '23505', null,
  'There is only one House Committee login'
);

insert into public.accounts (id, kind, person_id)
  values ('00000000-0000-4000-8000-0000000000a1', 'resident', '00000000-0000-4000-8000-000000000001');
select throws_ok(
  $$ insert into public.accounts (id, kind, person_id)
     values ('00000000-0000-4000-8000-0000000000a2', 'admin', '00000000-0000-4000-8000-000000000001') $$,
  '23505', null,
  'A person has one login only'
);

-- Offboarding.
select throws_ok(
  $$ update public.people set active = false where id = '00000000-0000-4000-8000-000000000002' $$,
  '23514', null,
  'Deactivating a person records when it happened'
);

update public.people set active = false, deactivated_at = now() where id = '00000000-0000-4000-8000-000000000002';
select ok(
  exists (
    select 1 from public.audit_log
    where table_name = 'people' and row_id = '00000000-0000-4000-8000-000000000002'
      and (before ->> 'active')::boolean and not (after ->> 'active')::boolean
  ),
  'Deactivating a person is written to the audit log'
);

select * from finish();
rollback;
