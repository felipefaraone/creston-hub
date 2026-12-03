-- GENERATED from supabase/access/rules/14_meal_rules.sql by scripts/rls/generate.ts. Edit the template.
-- Rule tests: meal deadlines, the usual week, away and guests (003 §2, prototype v4.2, review of
-- 2 December 2026). Meal deadline logic: reviewed by a fresh session before merge (doc 12).
--
-- Every deadline used here falls at midnight, so no test depends on the time of day it runs.
-- "today" is today in Sydney. Dates far in the past are always closed, far in the future open.
--
-- Settings used:
--   A  every meal closes at midnight at the start of its day: today closed, tomorrow onwards open.
--   P  packed lunch closes at midnight the day before, lunch at midnight on the day: tomorrow's
--      packed lunch is closed while tomorrow's lunch is open.
--   B  the same numbers as P, used for the usual week: tomorrow's breakfast is still open but
--      tomorrow's packed lunch, later that day, has closed (deadlines out of meal order).
begin;
create extension if not exists pgtap with schema extensions;
select plan(37);

-- Invented rows for the access tests. Never real Creston data.
-- Copied into every generated access test file by scripts/rls/generate.ts (do not edit the copies).
--
-- People:   R1 resident (the actor "me"), R2 resident (the "other"), RX resident who has left,
--           PA admin, PH housekeeping, PC cook, PN active person with no login yet.
-- Logins:   aR1 aR2 aRX aA aH aC, aM the shared House Committee login, aSpare an Auth user
--           with no login row yet.

insert into auth.users (id) values
  ('20000000-0000-4000-8000-000000000001'), ('20000000-0000-4000-8000-000000000002'),
  ('20000000-0000-4000-8000-000000000003'), ('20000000-0000-4000-8000-000000000004'),
  ('20000000-0000-4000-8000-000000000005'), ('20000000-0000-4000-8000-000000000006'),
  ('20000000-0000-4000-8000-000000000007'), ('20000000-0000-4000-8000-000000000008');

insert into public.corridors (id, name, colour) values
  ('30000000-0000-4000-8000-000000000001', 'Test corridor', 'yellow');

insert into public.people (id, full_name, corridor_id, active, deactivated_at) values
  ('10000000-0000-4000-8000-000000000001', 'Test Resident One', '30000000-0000-4000-8000-000000000001', true, null),
  ('10000000-0000-4000-8000-000000000002', 'Test Resident Two', '30000000-0000-4000-8000-000000000001', true, null),
  ('10000000-0000-4000-8000-000000000003', 'Test Resident Left', null, false, now()),
  ('10000000-0000-4000-8000-000000000004', 'Test Admin', null, true, null),
  ('10000000-0000-4000-8000-000000000005', 'Test Housekeeping', null, true, null),
  ('10000000-0000-4000-8000-000000000006', 'Test Cook', null, true, null),
  ('10000000-0000-4000-8000-000000000007', 'Test New Arrival', null, true, null);

insert into public.accounts (id, kind, person_id) values
  ('20000000-0000-4000-8000-000000000001', 'resident', '10000000-0000-4000-8000-000000000001'),
  ('20000000-0000-4000-8000-000000000002', 'resident', '10000000-0000-4000-8000-000000000002'),
  ('20000000-0000-4000-8000-000000000003', 'resident', '10000000-0000-4000-8000-000000000003'),
  ('20000000-0000-4000-8000-000000000004', 'admin', '10000000-0000-4000-8000-000000000004'),
  ('20000000-0000-4000-8000-000000000005', 'housekeeping', '10000000-0000-4000-8000-000000000005'),
  ('20000000-0000-4000-8000-000000000006', 'cook', '10000000-0000-4000-8000-000000000006'),
  ('20000000-0000-4000-8000-000000000007', 'committee', null);

insert into public.person_details (person_id, mobile, room) values
  ('10000000-0000-4000-8000-000000000001', '+61400000001', 'T1'),
  ('10000000-0000-4000-8000-000000000002', '+61400000002', 'T2'),
  ('10000000-0000-4000-8000-000000000003', '+61400000003', 'T3'),
  ('10000000-0000-4000-8000-000000000004', '+61400000004', null),
  ('10000000-0000-4000-8000-000000000005', '+61400000005', null),
  ('10000000-0000-4000-8000-000000000006', '+61400000006', null);

insert into public.person_roles (person_id, role_id)
  select '10000000-0000-4000-8000-000000000002', id from public.roles where key = 'tutor';

insert into public.duty_types (id, key, name) values
  ('40000000-0000-4000-8000-000000000099', 'test_spare', 'Test spare duty');

insert into public.assignments (id, duty_type_id, person_id, on_date, starts_at, ends_at, published_at)
select v.id::uuid, d.id, v.person::uuid, v.on_date::date, v.s::time, v.e::time, v.pub::timestamptz
from (values
  ('50000000-0000-4000-8000-000000000001', 'reception',     '10000000-0000-4000-8000-000000000001', '2099-01-05', '18:00', '19:00', '2026-12-01'),
  ('50000000-0000-4000-8000-000000000002', 'reception',     '10000000-0000-4000-8000-000000000002', '2099-01-06', '18:00', '19:00', '2026-12-01'),
  ('50000000-0000-4000-8000-000000000003', 'reception',     '10000000-0000-4000-8000-000000000002', '2099-01-07', '18:00', '19:00', null),
  ('50000000-0000-4000-8000-000000000004', 'kitchen_shift', '10000000-0000-4000-8000-000000000001', '2099-01-05', '17:00', '18:00', '2026-12-01'),
  ('50000000-0000-4000-8000-000000000005', 'kitchen_shift', '10000000-0000-4000-8000-000000000002', '2099-01-08', '17:00', '18:00', null)
) as v (id, duty, person, on_date, s, e, pub)
join public.duty_types d on d.key = v.duty;

insert into public.chores (person_id, title, starts_on, ends_on) values
  ('10000000-0000-4000-8000-000000000001', 'Test chore one', '2099-01-01', '2099-06-30'),
  ('10000000-0000-4000-8000-000000000002', 'Test chore two', '2099-01-01', '2099-06-30');

insert into public.requests (id, kind, created_by, about_person_id, route_to, subject, assignment_id) values
  ('60000000-0000-4000-8000-000000000001', 'message', '20000000-0000-4000-8000-000000000001', null, 'admin', 'Test message from one', null),
  ('60000000-0000-4000-8000-000000000002', 'message', '20000000-0000-4000-8000-000000000002', null, 'admin', 'Test message from two', null),
  ('60000000-0000-4000-8000-000000000003', 'broken', '20000000-0000-4000-8000-000000000002', null, 'housekeeping', 'Test broken tap', null),
  ('60000000-0000-4000-8000-000000000004', 'cover', '20000000-0000-4000-8000-000000000002', null, 'admin', 'Test cover for reception', '50000000-0000-4000-8000-000000000002'),
  ('60000000-0000-4000-8000-000000000005', 'message', '20000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000001', 'housekeeping', 'Test message to one', null),
  ('60000000-0000-4000-8000-000000000006', 'guest', '20000000-0000-4000-8000-000000000001', null, 'housekeeping', 'Test guest of one', null),
  ('60000000-0000-4000-8000-000000000007', 'guest', '20000000-0000-4000-8000-000000000002', null, 'housekeeping', 'Test guest of two', null),
  ('60000000-0000-4000-8000-000000000008', 'guest', '20000000-0000-4000-8000-000000000001', null, 'housekeeping', 'Test second guest of one', null),
  ('60000000-0000-4000-8000-000000000009', 'guest', '20000000-0000-4000-8000-000000000002', null, 'housekeeping', 'Test second guest of two', null),
  ('60000000-0000-4000-8000-000000000010', 'message', '20000000-0000-4000-8000-000000000007', null, 'admin', 'Test message from committee', null);

insert into public.request_messages (request_id, author, body) values
  ('60000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'Test thread one'),
  ('60000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000002', 'Test reason for cover'),
  ('60000000-0000-4000-8000-000000000005', '20000000-0000-4000-8000-000000000005', 'Test note from housekeeping');

insert into public.meal_patterns (id, person_id, applies_from_date, applies_from_meal) values
  ('70000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', '2026-01-01', 'breakfast'),
  ('70000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', '2026-01-01', 'breakfast');
insert into public.meal_pattern_slots (pattern_id, weekday, meal, variant) values
  ('70000000-0000-4000-8000-000000000001', 1, 'dinner', 'normal'),
  ('70000000-0000-4000-8000-000000000002', 1, 'dinner', 'late');

insert into public.absences (id, person_id, starts_on, ends_on) values
  ('71000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', '2099-02-01', '2099-02-03'),
  ('71000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', '2099-02-01', '2099-02-03');

insert into public.meal_overrides (person_id, on_date, meal, eating, variant) values
  ('10000000-0000-4000-8000-000000000001', '2099-01-10', 'dinner', true, 'normal'),
  ('10000000-0000-4000-8000-000000000002', '2099-01-10', 'dinner', true, 'late');

insert into public.person_diets (person_id, diet) values
  ('10000000-0000-4000-8000-000000000001', 'halal'),
  ('10000000-0000-4000-8000-000000000002', 'gluten_free'),
  ('10000000-0000-4000-8000-000000000003', 'no_pork');

insert into public.guest_meals (request_id, host_person_id, on_date, meal, guests) values
  ('60000000-0000-4000-8000-000000000006', '10000000-0000-4000-8000-000000000001', '2099-01-12', 'dinner', 1),
  ('60000000-0000-4000-8000-000000000007', '10000000-0000-4000-8000-000000000002', '2099-01-12', 'dinner', 2);

-- e2's author is R2 only so that "someone else's event" exists for every actor.
insert into public.events (id, title, starts_at, created_by) values
  ('80000000-0000-4000-8000-000000000001', 'Test formal dinner', '2099-03-20 18:00+11', '20000000-0000-4000-8000-000000000004'),
  ('80000000-0000-4000-8000-000000000002', 'Test talk', '2099-03-21 19:00+11', '20000000-0000-4000-8000-000000000002'),
  ('80000000-0000-4000-8000-000000000004', 'Test committee social', '2099-03-22 19:00+11', '20000000-0000-4000-8000-000000000007');

insert into public.rsvps (event_id, person_id, response)
  select '80000000-0000-4000-8000-000000000001', id, 'yes' from public.people
  where id in ('10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002',
               '10000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000005',
               '10000000-0000-4000-8000-000000000006');

insert into public.notices (id, title, published_at, expires_at, created_by) values
  ('81000000-0000-4000-8000-000000000001', 'Test live notice', now() - interval '1 day', now() + interval '30 days', '20000000-0000-4000-8000-000000000004'),
  ('81000000-0000-4000-8000-000000000002', 'Test expired notice', '2000-01-01', '2001-01-01', '20000000-0000-4000-8000-000000000004'),
  ('81000000-0000-4000-8000-000000000003', 'Test housekeeping notice', now() - interval '1 day', now() + interval '30 days', '20000000-0000-4000-8000-000000000005'),
  ('81000000-0000-4000-8000-000000000004', 'Test committee notice', now() - interval '1 day', now() + interval '30 days', '20000000-0000-4000-8000-000000000007'),
  -- Not something a resident can publish; present so "someone else's notice" exists for every actor.
  ('81000000-0000-4000-8000-000000000005', 'Test notice by two', now() - interval '1 day', now() + interval '30 days', '20000000-0000-4000-8000-000000000002');

insert into public.notice_reads (notice_id, account_id)
  select '81000000-0000-4000-8000-000000000001', id from public.accounts where id <> '20000000-0000-4000-8000-000000000003';

insert into public.guides (id, slug, title, review_due_on, settling_task) values
  ('82000000-0000-4000-8000-000000000001', 'test-printer', 'Test printer guide', '2099-01-01', true),
  ('82000000-0000-4000-8000-000000000002', 'test-laundry', 'Test laundry guide', '2099-01-01', false);

insert into public.guide_ticks (guide_id, person_id)
  select '82000000-0000-4000-8000-000000000001', id from public.people
  where id in ('10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002',
               '10000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000005',
               '10000000-0000-4000-8000-000000000006');

insert into public.laundry_bookings (person_id, machine, on_date, starts_at, ends_at) values
  ('10000000-0000-4000-8000-000000000001', 'washer', '2099-01-05', '08:00', '08:30'),
  ('10000000-0000-4000-8000-000000000002', 'washer', '2099-01-05', '08:30', '09:00'),
  ('10000000-0000-4000-8000-000000000004', 'washer', '2099-01-05', '09:00', '09:30'),
  ('10000000-0000-4000-8000-000000000005', 'washer', '2099-01-05', '09:30', '10:00'),
  ('10000000-0000-4000-8000-000000000006', 'washer', '2099-01-05', '10:00', '10:30');

insert into public.room_checks (person_id, kind, checked_on) values
  ('10000000-0000-4000-8000-000000000001', 'move_in', '2099-01-01'),
  ('10000000-0000-4000-8000-000000000002', 'move_in', '2099-01-01');

insert into public.feasts (id, on_date, name) values
  ('83000000-0000-4000-8000-000000000001', '2099-08-15', 'Test feast');

insert into public.notifications (account_id, kind, title)
  select id, 'notice', 'Test notification' from public.accounts where id <> '20000000-0000-4000-8000-000000000003';

insert into public.notification_prefs (account_id, kind, enabled)
  select id, 'notice', false from public.accounts where id <> '20000000-0000-4000-8000-000000000003';

insert into public.push_subscriptions (account_id, endpoint, p256dh, auth_key)
  select id, 'https://push.example.test/' || id, 'test-key', 'test-auth' from public.accounts
  where id <> '20000000-0000-4000-8000-000000000003';

insert into public.photo_queue (person_id, storage_path, status, reviewed_at)
  select id, id || '/test.jpg', 'approved', now() from public.people
  where id in ('10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002',
               '10000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000005',
               '10000000-0000-4000-8000-000000000006');

insert into public.invitations (id, email, kind, person_id) values
  ('84000000-0000-4000-8000-000000000001', 'test.new.arrival@example.test', 'resident', '10000000-0000-4000-8000-000000000007');

-- ---------------------------------------------------------------------------
-- Helpers for the tests. They live in pg_temp and vanish with the session.
-- ---------------------------------------------------------------------------

-- Runs a statement as a signed in account and reports allowed (it touched at least one row),
-- denied (no privilege, refused by a rule, or zero rows), or the unexpected error.
-- Everything it does is rolled back.
create function pg_temp.attempt(actor uuid, stmt text) returns text
language plpgsql
as $$
declare
  n bigint;
begin
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', actor, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    execute stmt;
    get diagnostics n = row_count;
    raise exception using errcode = 'P0099', message = n::text;
  exception
    when sqlstate 'P0099' then
      return case when sqlerrm::bigint > 0 then 'allowed' else 'denied' end;
    when insufficient_privilege then
      return 'denied';
    when others then
      return 'error ' || sqlstate || ': ' || sqlerrm;
  end;
end;
$$;

-- Runs a counting query as a signed in account and returns the number. Rolled back.
create function pg_temp.count_as(actor uuid, query text) returns bigint
language plpgsql
as $$
declare
  n bigint;
begin
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', actor, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    execute query into n;
    raise exception using errcode = 'P0099', message = n::text;
  exception
    when sqlstate 'P0099' then
      return sqlerrm::bigint;
    when insufficient_privilege then
      return 0;
  end;
end;
$$;

-- Runs an optional statement, then a query, both as a signed in account, and returns the
-- query's first value as text (or the error message). Rolled back.
create function pg_temp.value_as(actor uuid, stmt text, query text) returns text
language plpgsql
as $$
declare
  v text;
begin
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', actor, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    if stmt is not null then
      execute stmt;
    end if;
    execute query into v;
    raise exception using errcode = 'P0099', message = coalesce(v, 'null');
  exception
    when sqlstate 'P0099' then
      return sqlerrm;
    when others then
      return 'error: ' || sqlerrm;
  end;
end;
$$;

-- Same as attempt, but returns the error text so a test can check a rule's own message.
create function pg_temp.error_as(actor uuid, stmt text) returns text
language plpgsql
as $$
begin
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', actor, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    execute stmt;
    raise exception using errcode = 'P0099', message = 'no error';
  exception
    when sqlstate 'P0099' then
      return 'no error';
    when others then
      return sqlerrm;
  end;
end;
$$;

create function pg_temp.deadlines(breakfast int, packed int, lunch int, dinner int) returns void
language sql
as $$
  update public.settings set value = jsonb_build_object('days_before', breakfast, 'at', '00:00') where key = 'meal.breakfast.closes';
  update public.settings set value = jsonb_build_object('days_before', packed, 'at', '00:00') where key = 'meal.packed_lunch.closes';
  update public.settings set value = jsonb_build_object('days_before', lunch, 'at', '00:00') where key = 'meal.lunch.closes';
  update public.settings set value = jsonb_build_object('days_before', dinner, 'at', '00:00') where key = 'meal.dinner.closes';
$$;

select pg_temp.deadlines(0, 0, 0, 0); -- A

-- ---- marking ----------------------------------------------------------------------------

select is(pg_temp.attempt('20000000-0000-4000-8000-000000000001',
  $$insert into public.meal_overrides (person_id, on_date, meal, eating, variant) values ('10000000-0000-4000-8000-000000000001', '2099-02-10', 'lunch', true, 'normal')$$),
  'allowed', 'A resident can mark her own meal while it is open');
select is(pg_temp.error_as('20000000-0000-4000-8000-000000000001',
  $$insert into public.meal_overrides (person_id, on_date, meal, eating, variant) values ('10000000-0000-4000-8000-000000000001', '2000-01-10', 'lunch', true, 'normal')$$),
  'This meal has closed', 'A resident cannot mark a meal that has closed');

insert into public.meal_overrides (person_id, on_date, meal, eating, variant)
  values ('10000000-0000-4000-8000-000000000001', '2000-01-11', 'dinner', true, 'normal');
select is(pg_temp.error_as('20000000-0000-4000-8000-000000000001',
  $$delete from public.meal_overrides where person_id = '10000000-0000-4000-8000-000000000001' and on_date = '2000-01-11'$$),
  'This meal has closed', 'A resident cannot clear a mark once the meal has closed');
select is(pg_temp.error_as('20000000-0000-4000-8000-000000000001',
  $$update public.meal_overrides set on_date = '2099-02-11' where person_id = '10000000-0000-4000-8000-000000000001' and on_date = '2099-01-10'$$),
  'A mark cannot be moved to another day or meal', 'A mark cannot be moved to another day');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000001',
  $$insert into public.meal_overrides (person_id, on_date, meal, eating, variant) values ('10000000-0000-4000-8000-000000000002', '2099-02-10', 'lunch', true, 'normal')$$),
  'denied', 'A resident cannot mark another resident''s meal');

select is(pg_temp.attempt('20000000-0000-4000-8000-000000000005',
  $$insert into public.meal_overrides (person_id, on_date, meal, eating, variant) values ('10000000-0000-4000-8000-000000000002', '2000-01-12', 'dinner', false, null)$$),
  'allowed', 'Housekeeping can change any resident''s meal, even after it has closed');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000005',
  $$insert into public.meal_overrides (person_id, on_date, meal, eating, variant) values ('10000000-0000-4000-8000-000000000002', '2000-01-13', 'dinner', false, null)$$,
  $$select changed_by::text from public.meal_overrides where person_id = '10000000-0000-4000-8000-000000000002' and on_date = '2000-01-13'$$),
  '20000000-0000-4000-8000-000000000005', 'A change by housekeeping is recorded as hers, so the resident can be told');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000001',
  $$insert into public.meal_overrides (person_id, on_date, meal, eating, variant, changed_by) values ('10000000-0000-4000-8000-000000000001', '2099-02-12', 'dinner', true, 'normal', '20000000-0000-4000-8000-000000000005')$$,
  $$select changed_by::text from public.meal_overrides where person_id = '10000000-0000-4000-8000-000000000001' and on_date = '2099-02-12'$$),
  '20000000-0000-4000-8000-000000000001', 'A resident cannot pretend housekeeping changed her meal');

-- ---- usual week ----------------------------------------------------------------------------

select is(pg_temp.value_as('20000000-0000-4000-8000-000000000001', null,
  $$select starts_date::text || ' ' || starts_meal from public.set_my_usual_week('[{"weekday": 1, "meal": "dinner", "variant": "late"}]')$$),
  ((private.college_today() + 1)::text || ' breakfast'),
  'A new usual week starts right after the last meal that has closed');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000001',
  $$select public.set_my_usual_week('[{"weekday": 1, "meal": "dinner", "variant": "late"}]'), public.set_my_usual_week('[{"weekday": 2, "meal": "lunch", "variant": "packed"}]')$$,
  $$select count(*)::text from public.meal_patterns where person_id = '10000000-0000-4000-8000-000000000001'$$),
  '2', 'Saving the usual week twice before it starts keeps one new version, not two');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000001',
  $$select public.set_my_usual_week('[{"weekday": 1, "meal": "dinner", "variant": "late"}]'), public.set_my_usual_week('[{"weekday": 2, "meal": "lunch", "variant": "packed"}]')$$,
  $$select string_agg(s.weekday || ' ' || s.meal || ' ' || s.variant, ', ') from public.meal_pattern_slots s join public.meal_patterns p on p.id = s.pattern_id where p.person_id = '10000000-0000-4000-8000-000000000001' and p.applies_from_date > '2026-01-01'$$),
  '2 lunch packed', 'The second save replaces the first');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000004', null,
  $$select starts_meal::text from public.set_my_usual_week('[]')$$),
  'error: Only an active resident can do this', 'Staff do not set a usual week');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000001', null,
  $$select starts_meal::text from public.set_my_usual_week(null)$$),
  'error: slots must be a list', 'A missing week is refused rather than saved as not eating at all');

select pg_temp.deadlines(0, 1, 0, 0); -- B
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000001', null,
  $$select starts_date::text || ' ' || starts_meal from public.set_my_usual_week('[]')$$),
  ((private.college_today() + 1)::text || ' dinner'),
  'When deadlines close out of order, the usual week still never rewrites a closed meal');

select pg_temp.deadlines(0, 0, 0, 0); -- A
insert into public.meal_patterns (person_id, applies_from_date, applies_from_meal)
  values ('10000000-0000-4000-8000-000000000001', private.college_today() + 3, 'lunch');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000001', null,
  $$select starts_date::text || ' ' || starts_meal from public.set_my_usual_week('[]')$$),
  ((private.college_today() + 3)::text || ' lunch'),
  'A new save never starts before a version already saved, even after the office relaxes a deadline');
delete from public.meal_patterns where person_id = '10000000-0000-4000-8000-000000000001' and applies_from_date > '2026-01-01';

-- ---- packed lunch (P) ------------------------------------------------------------------------

select pg_temp.deadlines(0, 1, 0, 0); -- P
select is(pg_temp.error_as('20000000-0000-4000-8000-000000000001',
  format($$insert into public.meal_overrides (person_id, on_date, meal, eating, variant) values ('10000000-0000-4000-8000-000000000001', %L, 'lunch', true, 'packed')$$, private.college_today() + 1)),
  'This meal has closed', 'A resident cannot switch to packed lunch after packed lunch has closed');
insert into public.meal_overrides (person_id, on_date, meal, eating, variant)
  values ('10000000-0000-4000-8000-000000000001', private.college_today() + 1, 'lunch', true, 'packed');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000001',
  format($$update public.meal_overrides set variant = 'normal' where person_id = '10000000-0000-4000-8000-000000000001' and on_date = %L and meal = 'lunch'$$, private.college_today() + 1)),
  'allowed', 'A resident can switch from packed back to normal lunch while lunch is open');

update public.meal_overrides set eating = false, variant = null
  where person_id = '10000000-0000-4000-8000-000000000001' and on_date = private.college_today() + 1 and meal = 'lunch';
insert into public.meal_pattern_slots (pattern_id, weekday, meal, variant)
  values ('70000000-0000-4000-8000-000000000001', extract(isodow from private.college_today() + 1)::smallint, 'lunch', 'packed');
select is(pg_temp.error_as('20000000-0000-4000-8000-000000000001',
  format($$delete from public.meal_overrides where person_id = '10000000-0000-4000-8000-000000000001' and on_date = %L and meal = 'lunch'$$, private.college_today() + 1)),
  'This meal has closed', 'Clearing a mark cannot bring back a usual week choice that has closed');

-- ---- away (A) ---------------------------------------------------------------------------------

select pg_temp.deadlines(0, 0, 0, 0); -- A
insert into public.meal_overrides (person_id, on_date, meal, eating, variant)
  values ('10000000-0000-4000-8000-000000000001', private.college_today(), 'breakfast', true, 'normal');

select is(pg_temp.value_as('20000000-0000-4000-8000-000000000001',
  format('select public.set_away(%L, %L)', private.college_today(), private.college_today() + 1),
  $$select count(*)::text from public.meal_overrides where person_id = '10000000-0000-4000-8000-000000000001' and absence_id is not null$$),
  '3', 'Going away clears only the meals still open in the range');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000001',
  format('select public.set_away(%L, %L)', private.college_today(), private.college_today() + 1),
  format($$select eating::text from public.meal_overrides where person_id = '10000000-0000-4000-8000-000000000001' and on_date = %L and meal = 'breakfast'$$, private.college_today())),
  'true', 'A meal that has already closed stays counted when she goes away');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000001',
  format('select public.cancel_away(public.set_away(%L, %L))', private.college_today(), private.college_today() + 1),
  format($$select count(*)::text from public.meal_overrides where person_id = '10000000-0000-4000-8000-000000000001' and on_date between %L and %L$$, private.college_today(), private.college_today() + 1)),
  '1', 'Coming back early returns the open meals to her usual week');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000001',
  format('select public.cancel_away(public.set_away(%L, %L))', private.college_today(), private.college_today() + 3),
  format($$select ends_on::text from public.absences where person_id = '10000000-0000-4000-8000-000000000001' and starts_on = %L$$, private.college_today())),
  private.college_today()::text, 'Coming back early keeps the record of the days already away');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000001',
  format($$select public.set_away(%L, %L); update public.meal_overrides set eating = true, variant = 'normal' where person_id = '10000000-0000-4000-8000-000000000001' and on_date = %L and meal = 'dinner'$$,
         private.college_today() + 1, private.college_today() + 2, private.college_today() + 1),
  format($$select (absence_id is null)::text from public.meal_overrides where person_id = '10000000-0000-4000-8000-000000000001' and on_date = %L and meal = 'dinner'$$, private.college_today() + 1)),
  'true', 'Marking a meal while away takes it out of the away period, so coming back does not erase it');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000001', null,
  $$select public.set_away('2000-01-01', '2000-01-02')::text$$),
  'error: Away cannot start in the past', 'Away cannot start in the past');
select ok(pg_temp.value_as('20000000-0000-4000-8000-000000000001', null,
  $$select public.set_away('2099-02-02', '2099-02-05')::text$$) like '%absences_do_not_overlap%',
  'Two away periods cannot overlap');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000001', null,
  $$select public.cancel_away('71000000-0000-4000-8000-000000000002')::text$$),
  'error: That away period is not yours', 'A resident cannot end another resident''s away period');

-- ---- guests -----------------------------------------------------------------------------------
-- A resident asks for a guest only through ask_for_guest (review of 4 December 2026, M1 and L4).

update public.settings set value = '1' where key = 'guest.notice_days';
select is(pg_temp.error_as('20000000-0000-4000-8000-000000000001',
  format($$select public.ask_for_guest(%L, 'dinner', 'Test Friend')$$, private.college_today())),
  'Guests need 1 day(s) notice', 'A guest needs the notice set in settings');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000001',
  format($$select public.ask_for_guest(%L, 'dinner', 'Test Friend')$$, private.college_today() + 1),
  $$select count(*)::text from public.guest_meals g join public.requests r on r.id = g.request_id
    where g.guest_names = 'Test Friend' and g.guests = 1 and g.status = 'requested'
      and r.kind = 'guest' and r.route_to = 'housekeeping' and r.status = 'open'$$),
  '1', 'Asking for a guest for tomorrow makes the request to housekeeping and the counted guest together');
select is(pg_temp.error_as('20000000-0000-4000-8000-000000000001',
  format($$select public.ask_for_guest(%L, 'breakfast', 'Test Friend')$$, private.college_today() + 2)),
  'Guests come to lunch or dinner', 'Guests come to lunch or dinner only');
select is(pg_temp.error_as('20000000-0000-4000-8000-000000000001',
  format($$select public.ask_for_guest(%L, 'lunch', '  ')$$, private.college_today() + 2)),
  'Give your friend''s name', 'A guest needs a name');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000001',
  format($$insert into public.guest_meals (request_id, host_person_id, on_date, meal, guests) values ('60000000-0000-4000-8000-000000000008', '10000000-0000-4000-8000-000000000001', %L, 'dinner', 20)$$, private.college_today() + 2)),
  'denied', 'A resident cannot add guest rows directly, only by asking for a guest');
select is(pg_temp.error_as('20000000-0000-4000-8000-000000000004',
  format($$select public.ask_for_guest(%L, 'dinner', 'Test Friend')$$, private.college_today() + 2)),
  'Only an active resident can do this', 'Only residents host guests');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000005',
  format($$insert into public.guest_meals (request_id, host_person_id, on_date, meal, guests) values ('60000000-0000-4000-8000-000000000009', '10000000-0000-4000-8000-000000000002', %L, 'dinner', 1)$$, private.college_today())),
  'allowed', 'Housekeeping can add a guest on the day');

insert into public.guest_meals (request_id, host_person_id, on_date, meal, guests, guest_names)
  values ('60000000-0000-4000-8000-000000000008', '10000000-0000-4000-8000-000000000001', private.college_today() + 3, 'lunch', 1, 'Test Waiting');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000001',
  $$update public.requests set status = 'withdrawn' where id = '60000000-0000-4000-8000-000000000008'$$,
  $$select count(*)::text from public.guest_meals where request_id = '60000000-0000-4000-8000-000000000008'$$),
  '0', 'Withdrawing a guest request takes the guest off the count in the same step');
update public.guest_meals set status = 'confirmed' where request_id = '60000000-0000-4000-8000-000000000008';
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000001',
  $$update public.requests set status = 'withdrawn' where id = '60000000-0000-4000-8000-000000000008'$$,
  $$select count(*)::text from public.guest_meals where request_id = '60000000-0000-4000-8000-000000000008'$$),
  '0', 'Withdrawing takes a confirmed guest off the count too');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000005',
  $$update public.requests set status = 'declined', closed_at = now() where id = '60000000-0000-4000-8000-000000000008'$$,
  $$select status::text from public.guest_meals where request_id = '60000000-0000-4000-8000-000000000008'$$),
  'declined', 'When housekeeping declines a guest request, the guest is marked declined and no longer counted');
update public.guest_meals set on_date = private.college_today() where request_id = '60000000-0000-4000-8000-000000000008';
select is(pg_temp.error_as('20000000-0000-4000-8000-000000000004',
  $$update public.requests set status = 'declined', closed_at = now() where id = '60000000-0000-4000-8000-000000000008'$$),
  'no error', 'The office can decline a guest for today: notice applies to asking, not to an answer');

select * from finish();
rollback;
