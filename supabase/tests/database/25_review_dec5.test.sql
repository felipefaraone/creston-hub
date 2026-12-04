-- Fixes from the independent review of 5 December 2026 (migration 22). All rows are invented.
-- Deadlines here fall at midnight, so no test depends on the time of day it runs.
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);
grant usage on schema extensions to authenticated;

insert into auth.users (id) values
  ('78000000-0000-4000-8000-00000000000a'), ('78000000-0000-4000-8000-00000000000b'),
  ('78000000-0000-4000-8000-00000000000c'), ('78000000-0000-4000-8000-00000000000e');
insert into public.people (id, full_name, active) values
  ('68000000-0000-4000-8000-00000000000a', 'Test Resident A', true),
  ('68000000-0000-4000-8000-00000000000b', 'Test Resident B', true),
  ('68000000-0000-4000-8000-00000000000c', 'Test Resident C', true),
  ('68000000-0000-4000-8000-00000000000e', 'Test Office', true);
insert into public.accounts (id, kind, person_id) values
  ('78000000-0000-4000-8000-00000000000a', 'resident', '68000000-0000-4000-8000-00000000000a'),
  ('78000000-0000-4000-8000-00000000000b', 'resident', '68000000-0000-4000-8000-00000000000b'),
  ('78000000-0000-4000-8000-00000000000c', 'resident', '68000000-0000-4000-8000-00000000000c'),
  ('78000000-0000-4000-8000-00000000000e', 'admin', '68000000-0000-4000-8000-00000000000e');

create function pg_temp.as_member(account text, stmt text, password boolean default false) returns text
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', (case when password
    then json_build_object('sub', account, 'role', 'authenticated',
      'amr', json_build_array(json_build_object('method', 'password', 'timestamp', 1)))
    else json_build_object('sub', account, 'role', 'authenticated') end)::text, true);
  execute 'set local role authenticated';
  execute stmt;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return 'allowed';
exception when others then
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return sqlerrm;
end;
$$;

create function pg_temp.deadlines(days int) returns void language sql as $$
  update public.settings set value = jsonb_build_object('days_before', days, 'at', '00:00')
    where key in ('meal.breakfast.closes', 'meal.packed_lunch.closes', 'meal.lunch.closes', 'meal.dinner.closes');
$$;

-- ---- R1: "I am back" when part of the away period has closed ----------------------------
select pg_temp.deadlines(0); -- today closed, tomorrow on open
select is(pg_temp.as_member('78000000-0000-4000-8000-00000000000a',
  format('select public.set_away(%L, %L)', private.college_today() + 1, private.college_today() + 3)),
  'allowed', 'She marks herself away from tomorrow');
select pg_temp.deadlines(1); -- now tomorrow has closed too
select is(pg_temp.as_member('78000000-0000-4000-8000-00000000000a',
  $$select public.cancel_away(id) from public.absences where person_id = '68000000-0000-4000-8000-00000000000a'$$),
  'allowed', 'I am back works when the first day of the away period has already closed');
select is((select count(*) from public.meal_overrides
           where person_id = '68000000-0000-4000-8000-00000000000a' and on_date = private.college_today() + 1),
  3::bigint, 'The closed day stays counted as away (not eating), as the kitchen was told');
select is((select count(*) from public.meal_overrides
           where person_id = '68000000-0000-4000-8000-00000000000a' and on_date = private.college_today() + 3),
  0::bigint, 'and the days still open come back to her usual week');

-- ---- R2: a password session cannot register a phone ----------------------------------------
select is(pg_temp.as_member('78000000-0000-4000-8000-00000000000b',
  $$select public.register_my_device('https://fcm.googleapis.com/fcm/send/x', repeat('P', 87), repeat('A', 22))$$, true),
  'Only members of the house can get notifications',
  'A session signed in with a password cannot register a phone for her notifications');

-- ---- R3: guests only while the meal is open --------------------------------------------------
update public.settings set value = '0' where key = 'guest.notice_days';
select pg_temp.deadlines(0);
select is(pg_temp.as_member('78000000-0000-4000-8000-00000000000b',
  format($$select public.ask_for_guest(%L, 'dinner', 'Test Friend')$$, private.college_today() + 1)),
  'allowed', 'She asks for a guest while the meal is open');
select pg_temp.deadlines(1);
select is(pg_temp.as_member('78000000-0000-4000-8000-00000000000b',
  $$update public.requests set status = 'withdrawn' where kind = 'guest' and created_by = '78000000-0000-4000-8000-00000000000b'$$),
  'This meal has closed', 'Once the meal has closed she cannot withdraw the guest: the kitchen has counted her');
select is((select count(*) from public.guest_meals where host_person_id = '68000000-0000-4000-8000-00000000000b'),
  1::bigint, 'The guest stays counted');
select is(pg_temp.as_member('78000000-0000-4000-8000-00000000000c',
  format($$select public.ask_for_guest(%L, 'dinner', 'Test Late Friend')$$, private.college_today() + 1)),
  'This meal has closed', 'Nor can a guest be asked for once the meal has closed, whatever the notice setting');

-- ---- R4: leaving takes cakes about her and her answers to events to come ----------------------
insert into public.assignments (duty_type_id, person_id, about_person_id, on_date, published_at)
  select id, '68000000-0000-4000-8000-00000000000a', '68000000-0000-4000-8000-00000000000c', private.college_today() + 5, now()
  from public.duty_types where key = 'cake';
insert into public.events (id, title, starts_at, source) values
  ('98100000-0000-4000-8000-000000000001', 'Test formal', now() + interval '3 days', 'app');
insert into public.rsvps (event_id, person_id, response)
  values ('98100000-0000-4000-8000-000000000001', '68000000-0000-4000-8000-00000000000c', 'yes');
update public.people set active = false, deactivated_at = now() where id = '68000000-0000-4000-8000-00000000000c';
select is((select count(*) from public.assignments where about_person_id = '68000000-0000-4000-8000-00000000000c'),
  0::bigint, 'When she leaves, a cake for her birthday leaves the baker''s roster');
select is((select count(*) from public.rsvps where person_id = '68000000-0000-4000-8000-00000000000c'),
  0::bigint, 'and she is no longer counted as coming to events');

-- ---- R5: a reminder time that would never fire is refused -------------------------------------
select throws_ok(
  $$ update public.settings set value = '"23:57"' where key = 'duty.reminder_time' $$,
  '23514', 'The reminder time must be between 12:00 and 23:55',
  'A duty reminder time no run of the job would reach is refused'
);

-- ---- R6: a member cannot flood the inboxes ---------------------------------------------------
insert into public.requests (kind, status, created_by, route_to, subject)
  select 'other', 'open', '78000000-0000-4000-8000-00000000000b', 'admin', 'Test flood ' || g
  from generate_series(1, 18) g; -- plus her guest request above
select is(pg_temp.as_member('78000000-0000-4000-8000-00000000000b',
  $$insert into public.requests (kind, status, created_by, route_to, subject) values ('other', 'open', '78000000-0000-4000-8000-00000000000b', 'admin', 'Test twentieth')$$),
  'allowed', 'Twenty requests in a day are fine');
select is(pg_temp.as_member('78000000-0000-4000-8000-00000000000b',
  $$insert into public.requests (kind, status, created_by, route_to, subject) values ('other', 'open', '78000000-0000-4000-8000-00000000000b', 'admin', 'Test one too many')$$),
  'That is a lot of requests today. Try again tomorrow, or talk to the office.',
  'The twenty first in a day is refused, with words she can act on');

select * from finish();
rollback;
