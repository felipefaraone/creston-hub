-- What the kitchen reads (fresh review of M2, 4 December 2026): the cook sees who eats what but
-- never away periods (H1); the kitchen list includes residents invited but not signed in yet
-- (M3); saving the same choice keeps who last changed it (L2). All rows are invented.
begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

insert into auth.users (id) values
  ('72000000-0000-4000-8000-00000000000a'), ('72000000-0000-4000-8000-00000000000c'),
  ('72000000-0000-4000-8000-00000000000f'), ('72000000-0000-4000-8000-000000000011'),
  ('72000000-0000-4000-8000-000000000012');

-- A resident with a login. B resident invited, not signed in. L resident who has left.
-- S a staff person. C cook, F housekeeping, R a second resident login.
insert into public.people (id, full_name, active, deactivated_at) values
  ('62000000-0000-4000-8000-00000000000a', 'Test Resident A', true, null),
  ('62000000-0000-4000-8000-00000000000b', 'Test Invited B', true, null),
  ('62000000-0000-4000-8000-00000000000e', 'Test Left', false, now()),
  ('62000000-0000-4000-8000-000000000005', 'Test Staff', true, null),
  ('62000000-0000-4000-8000-00000000000c', 'Test Cook', true, null),
  ('62000000-0000-4000-8000-00000000000f', 'Test Housekeeping', true, null),
  ('62000000-0000-4000-8000-000000000012', 'Test Resident R', true, null);

insert into public.accounts (id, kind, person_id) values
  ('72000000-0000-4000-8000-00000000000a', 'resident', '62000000-0000-4000-8000-00000000000a'),
  ('72000000-0000-4000-8000-00000000000c', 'cook', '62000000-0000-4000-8000-00000000000c'),
  ('72000000-0000-4000-8000-00000000000f', 'housekeeping', '62000000-0000-4000-8000-00000000000f'),
  ('72000000-0000-4000-8000-000000000012', 'resident', '62000000-0000-4000-8000-000000000012');

insert into public.invitations (email, kind, person_id) values
  ('invited.b@example.test', 'resident', '62000000-0000-4000-8000-00000000000b'),
  ('staff@example.test', 'admin', '62000000-0000-4000-8000-000000000005');

insert into public.absences (id, person_id, starts_on, ends_on) values
  ('72100000-0000-4000-8000-000000000001', '62000000-0000-4000-8000-00000000000a', '2099-03-01', '2099-03-02');
insert into public.meal_overrides (person_id, on_date, meal, eating, variant, absence_id) values
  ('62000000-0000-4000-8000-00000000000a', '2099-03-01', 'lunch', false, null, '72100000-0000-4000-8000-000000000001'),
  ('62000000-0000-4000-8000-00000000000a', '2099-03-03', 'dinner', true, 'late', null),
  ('62000000-0000-4000-8000-00000000000e', '2099-03-03', 'dinner', true, 'normal', null);

create function pg_temp.as_account(account text, query text) returns setof text
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', account, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  return query execute query;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
exception when others then
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return next 'error: ' || sqlerrm;
end;
$$;

-- ---- H1: the cook reads who eats what, never away periods ---------------------------

select is_empty(
  $$ select * from pg_temp.as_account('72000000-0000-4000-8000-00000000000c',
       'select absence_id::text from public.meal_overrides') $$,
  'The cook cannot read the meal marks table, so no mark can show her an away period'
);

select results_eq(
  $$ select * from pg_temp.as_account('72000000-0000-4000-8000-00000000000c',
       $q$select on_date || ' ' || meal || ' ' || eating || ' ' || coalesce(variant::text, '-')
          from public.kitchen_marks('2099-03-01', '2099-03-07') order by 1$q$) $$,
  $$ values ('2099-03-01 lunch false -'), ('2099-03-03 dinner true late') $$,
  'The cook reads who eats what through kitchen_marks, people who have left left out'
);

select ok(
  not exists (
    select 1 from pg_catalog.pg_proc p
    where p.proname = 'kitchen_marks'
      and 'absence_id' = any (coalesce(p.proargnames, '{}'))
  ),
  'kitchen_marks has no away period in what it returns'
);

select results_eq(
  $$ select * from pg_temp.as_account('72000000-0000-4000-8000-00000000000f',
       'select count(*)::text from public.meal_overrides where absence_id is not null') $$,
  $$ values ('1') $$,
  'Housekeeping still reads marks with their away periods'
);

select results_eq(
  $$ select * from pg_temp.as_account('72000000-0000-4000-8000-000000000012',
       $q$select count(*)::text from public.kitchen_marks('2099-03-01', '2099-03-07')$q$) $$,
  $$ values ('error: Only the kitchen, housekeeping and the office can do this') $$,
  'A resident cannot read other residents'' marks through kitchen_marks'
);

select results_eq(
  $$ select * from pg_temp.as_account('72000000-0000-4000-8000-00000000000c',
       $q$select count(*)::text from public.kitchen_marks('2099-01-01', '2099-03-07')$q$) $$,
  $$ values ('error: Ask for at most 31 days') $$,
  'kitchen_marks answers at most 31 days at a time'
);

-- ---- M3: the kitchen list --------------------------------------------------------------

select results_eq(
  $$ select * from pg_temp.as_account('72000000-0000-4000-8000-00000000000f',
       'select full_name from public.kitchen_residents()') $$,
  $$ values ('Test Invited B'), ('Test Resident A'), ('Test Resident R') $$,
  'The kitchen list is every active resident, including one invited who has not signed in yet; never staff or leavers'
);

select results_eq(
  $$ select * from pg_temp.as_account('72000000-0000-4000-8000-000000000012',
       'select full_name from public.kitchen_residents()') $$,
  $$ values ('error: Only the kitchen, housekeeping and the office can do this') $$,
  'A resident cannot read the kitchen list'
);

-- ---- L2: saving the same choice keeps who changed it ---------------------------------------

select * from pg_temp.as_account('72000000-0000-4000-8000-00000000000a',
  $q$insert into public.meal_overrides (person_id, on_date, meal, eating, variant)
     values ('62000000-0000-4000-8000-00000000000a', '2099-03-04', 'dinner', true, 'late') returning 'x'$q$);
select * from pg_temp.as_account('72000000-0000-4000-8000-00000000000f',
  $q$update public.meal_overrides set eating = true, variant = 'late'
     where person_id = '62000000-0000-4000-8000-00000000000a' and on_date = '2099-03-04' returning 'x'$q$);
select is(
  (select changed_by::text from public.meal_overrides
   where person_id = '62000000-0000-4000-8000-00000000000a' and on_date = '2099-03-04'),
  '72000000-0000-4000-8000-00000000000a',
  'Housekeeping saving the same choice again keeps her as the one who chose it'
);
select * from pg_temp.as_account('72000000-0000-4000-8000-00000000000f',
  $q$update public.meal_overrides set eating = true, variant = 'normal'
     where person_id = '62000000-0000-4000-8000-00000000000a' and on_date = '2099-03-04' returning 'x'$q$);
select is(
  (select changed_by::text from public.meal_overrides
   where person_id = '62000000-0000-4000-8000-00000000000a' and on_date = '2099-03-04'),
  '72000000-0000-4000-8000-00000000000f',
  'A real change by housekeeping records housekeeping'
);

select ok(
  not has_function_privilege('authenticated', 'private.meal_override_keep_author()', 'execute')
  and not has_function_privilege('authenticated', 'private.guest_follows_request()', 'execute'),
  'The new triggers cannot be called from the browser'
);

select * from finish();
rollback;
