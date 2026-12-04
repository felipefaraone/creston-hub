-- The resident is told when housekeeping changes her meal (M2 item 5, 003 §2).
-- Wednesday 3 March 2027. Housekeeping is not bound by deadlines, so dates need not be open.
-- All rows are invented.
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

insert into auth.users (id) values
  ('71000000-0000-4000-8000-00000000000a'), ('71000000-0000-4000-8000-00000000000b'),
  ('71000000-0000-4000-8000-00000000000c'), ('71000000-0000-4000-8000-00000000000f');

-- A and B residents, C a resident who has left, F housekeeping.
insert into public.people (id, full_name, active, deactivated_at) values
  ('61000000-0000-4000-8000-00000000000a', 'Test Resident A', true, null),
  ('61000000-0000-4000-8000-00000000000b', 'Test Resident B', true, null),
  ('61000000-0000-4000-8000-00000000000c', 'Test Left', false, now()),
  ('61000000-0000-4000-8000-00000000000f', 'Test Housekeeping', true, null);

insert into public.accounts (id, kind, person_id) values
  ('71000000-0000-4000-8000-00000000000a', 'resident', '61000000-0000-4000-8000-00000000000a'),
  ('71000000-0000-4000-8000-00000000000b', 'resident', '61000000-0000-4000-8000-00000000000b'),
  ('71000000-0000-4000-8000-00000000000c', 'resident', '61000000-0000-4000-8000-00000000000c'),
  ('71000000-0000-4000-8000-00000000000f', 'housekeeping', '61000000-0000-4000-8000-00000000000f');

create function pg_temp.as_account(account text, stmt text) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', account, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  execute stmt;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
end;
$$;

create function pg_temp.told(account text) returns setof text
language sql as $$
  select body from public.notifications
  where account_id = account::uuid and kind = 'meal_changed_by_housekeeping'
  order by created_at, body
$$;

-- ---- housekeeping changes a resident's meal ------------------------------------

select pg_temp.as_account('71000000-0000-4000-8000-00000000000f', $$
  insert into public.meal_overrides (person_id, on_date, meal, eating, variant)
  values ('61000000-0000-4000-8000-00000000000a', '2027-03-03', 'dinner', false, null) $$);

select results_eq(
  $$ select * from pg_temp.told('71000000-0000-4000-8000-00000000000a') $$,
  $$ values ('Dinner on Wednesday 3 March: not eating.') $$,
  'When housekeeping changes her meal, she is told which meal, which day and what she is now down for'
);

select results_eq(
  $$ select title, link_path from public.notifications where account_id = '71000000-0000-4000-8000-00000000000a' $$,
  $$ values ('Housekeeping changed a meal', '/meals') $$,
  'The notice is titled "Housekeeping changed a meal" and opens Meals'
);

select is_empty(
  $$ select 1 from public.notifications where account_id <> '71000000-0000-4000-8000-00000000000a' $$,
  'Nobody else is told about her meal'
);

select pg_temp.as_account('71000000-0000-4000-8000-00000000000f', $$
  update public.meal_overrides set eating = true, variant = 'late'
  where person_id = '61000000-0000-4000-8000-00000000000a' and on_date = '2027-03-03' and meal = 'dinner' $$);
select pg_temp.as_account('71000000-0000-4000-8000-00000000000f', $$
  insert into public.meal_overrides (person_id, on_date, meal, eating, variant)
  values ('61000000-0000-4000-8000-00000000000a', '2027-03-04', 'lunch', true, 'packed') $$);

select results_eq(
  $$ select * from pg_temp.told('71000000-0000-4000-8000-00000000000a') $$,
  $$ values ('Dinner on Wednesday 3 March: late dinner.'), ('Dinner on Wednesday 3 March: not eating.'),
            ('Lunch on Thursday 4 March: packed lunch.') $$,
  'Each change tells her once, naming late dinner and packed lunch as such'
);

select pg_temp.as_account('71000000-0000-4000-8000-00000000000f', $$
  update public.meal_overrides set eating = true, variant = 'late'
  where person_id = '61000000-0000-4000-8000-00000000000a' and on_date = '2027-03-03' and meal = 'dinner' $$);

select is(
  (select count(*)::int from pg_temp.told('71000000-0000-4000-8000-00000000000a')),
  3,
  'Saving the same choice again tells her nothing new'
);

select pg_temp.as_account('71000000-0000-4000-8000-00000000000f', $$
  delete from public.meal_overrides
  where person_id = '61000000-0000-4000-8000-00000000000a' and on_date = '2027-03-04' and meal = 'lunch' $$);

select ok(
  'Lunch on Thursday 4 March: back to your usual week.' in (select pg_temp.told('71000000-0000-4000-8000-00000000000a')),
  'When housekeeping clears a change, she is told her usual week is back'
);

-- ---- nobody else triggers it ---------------------------------------------------

select pg_temp.as_account('71000000-0000-4000-8000-00000000000b', $$
  insert into public.meal_overrides (person_id, on_date, meal, eating, variant)
  values ('61000000-0000-4000-8000-00000000000b', current_date + 30, 'dinner', false, null) $$);

select is_empty(
  $$ select 1 from pg_temp.told('71000000-0000-4000-8000-00000000000b') $$,
  'Her own change tells her nothing'
);

insert into public.meal_overrides (person_id, on_date, meal, eating, variant)
values ('61000000-0000-4000-8000-00000000000b', '2027-03-05', 'lunch', false, null);

select is_empty(
  $$ select 1 from pg_temp.told('71000000-0000-4000-8000-00000000000b') $$,
  'A change with no one signed in (a job, a migration) tells nobody'
);

-- Since M3 (review L3) housekeeping cannot change the meals of someone who has left at all.
select throws_ok(
  $$ select pg_temp.as_account('71000000-0000-4000-8000-00000000000f', $q$
       insert into public.meal_overrides (person_id, on_date, meal, eating, variant)
       values ('61000000-0000-4000-8000-00000000000c', '2027-03-03', 'dinner', false, null) $q$) $$,
  '42501', null,
  'Housekeeping cannot change the meals of someone who has left'
);

select is_empty(
  $$ select 1 from public.notifications where account_id = '71000000-0000-4000-8000-00000000000c' $$,
  'Someone who has left is never written to'
);

-- ---- who reads it ----------------------------------------------------------------

select pg_temp.as_account('71000000-0000-4000-8000-00000000000b', $$
  create temporary table seen_by_b as select count(*) as n from public.notifications $$);
select is((select n::int from seen_by_b), 0, 'Another resident cannot read her notices');

select pg_temp.as_account('71000000-0000-4000-8000-00000000000a', $$
  create temporary table seen_by_a as select count(*) as n from public.notifications $$);
select is((select n::int from seen_by_a), 4, 'She reads her own notices');

-- ---- nothing new is callable ---------------------------------------------------

select ok(
  not has_function_privilege('authenticated', 'private.tell_resident_of_meal_change()', 'execute'),
  'The notice trigger cannot be called from the browser'
);
select ok(
  not has_function_privilege('authenticated',
    'private.meal_change_words(date, public.meal_kind, boolean, public.meal_variant)', 'execute'),
  'The wording helper cannot be called from the browser'
);

select * from finish();
rollback;
