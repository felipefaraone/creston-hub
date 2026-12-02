-- GENERATED from supabase/access/rules/13_request_rules.sql by scripts/rls/generate.ts. Edit the template.
-- Rule tests: requests and their conversations.
-- Fixture requests: q1 R1 to office, q2 R2 to office, q3 R2 broken (housekeeping), q4 R2 open
-- cover (office), q5 housekeeping to R1, q6 and q8 R1 guests, q7 and q9 R2 guests, q10 committee
-- to office.
begin;
create extension if not exists pgtap with schema extensions;
select plan(31);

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

-- Who sees what
select is(pg_temp.count_as('20000000-0000-4000-8000-000000000001', 'select count(*) from public.requests'), 5::bigint,
  'A resident sees her own requests, those addressed to her, and other residents'' open cover requests');
select is(pg_temp.count_as('20000000-0000-4000-8000-000000000001',
  $$select count(*) from public.requests where id in ('60000000-0000-4000-8000-000000000002', '60000000-0000-4000-8000-000000000003')$$), 0::bigint,
  'A resident cannot see another resident''s message or broken report');
select is(pg_temp.count_as('20000000-0000-4000-8000-000000000004', 'select count(*) from public.requests'), 10::bigint,
  'The office sees every request');
select is(pg_temp.count_as('20000000-0000-4000-8000-000000000005', 'select count(*) from public.requests'), 6::bigint,
  'Housekeeping sees its own inbox only');
select is(pg_temp.count_as('20000000-0000-4000-8000-000000000005',
  $$select count(*) from public.requests where route_to = 'admin'$$), 0::bigint,
  'Housekeeping cannot see what was sent to the office');
select is(pg_temp.count_as('20000000-0000-4000-8000-000000000007', 'select count(*) from public.requests'), 1::bigint,
  'The committee login sees only its own requests');

-- Asking
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000001',
  $$insert into public.requests (kind, route_to, subject, created_by) values ('broken', 'housekeeping', 'Test lamp', '20000000-0000-4000-8000-000000000001')$$),
  'allowed', 'A resident can report something broken to housekeeping');
select ok(pg_temp.error_as('20000000-0000-4000-8000-000000000001',
  $$insert into public.requests (kind, route_to, subject, created_by) values ('broken', 'admin', 'Test lamp', '20000000-0000-4000-8000-000000000001')$$)
  like '%requests_broken_goes_to_housekeeping%',
  'A broken report always goes to housekeeping, never the office');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000001',
  $$insert into public.requests (kind, route_to, subject, created_by, about_person_id) values ('message', 'admin', 'Test', '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002')$$),
  'denied', 'A resident cannot address a request to another resident');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000005',
  $$insert into public.requests (kind, route_to, subject, created_by, about_person_id) values ('message', 'housekeeping', 'Test', '20000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000002')$$),
  'allowed', 'Housekeeping can message a resident');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000001',
  $$insert into public.requests (kind, route_to, subject, created_by, assignment_id) values ('cover', 'admin', 'Test cover', '20000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000001')$$),
  'allowed', 'A resident can ask for cover for her own duty');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000001',
  $$insert into public.requests (kind, route_to, subject, created_by, assignment_id) values ('cover', 'admin', 'Test cover', '20000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000002')$$),
  'denied', 'A resident cannot ask for cover for someone else''s duty');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000001',
  $$insert into public.requests (kind, route_to, subject, created_by, status, closed_at) values ('message', 'admin', 'Test', '20000000-0000-4000-8000-000000000001', 'done', now())$$),
  'denied', 'A resident cannot open a request already marked done');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000001',
  $$insert into public.requests (kind, route_to, subject, created_by) values ('message', 'admin', 'Test', '20000000-0000-4000-8000-000000000002')$$),
  'denied', 'Nobody can ask in someone else''s name');

select ok(pg_temp.error_as('20000000-0000-4000-8000-000000000001',
  $$insert into public.requests (kind, route_to, subject, created_by, assignment_id, body) values ('cover', 'admin', 'Test cover', '20000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000001', 'I am unwell')$$)
  like '%requests_cover_has_no_text_or_photo%',
  'A cover request carries no text, so other residents never read her reason');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000001',
  $$insert into public.requests (kind, route_to, subject, created_by, assignment_id) values ('cover', 'admin', 'Test cover', '20000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000004')$$,
  $$select route_to::text from public.requests where assignment_id = '50000000-0000-4000-8000-000000000004'$$),
  'housekeeping', 'Cover for a kitchen shift goes to housekeeping, whatever inbox the asker picks');

-- Changing a request
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000001',
  $$update public.requests set status = 'withdrawn' where id = '60000000-0000-4000-8000-000000000001'$$,
  $$select (closed_at is not null)::text from public.requests where id = '60000000-0000-4000-8000-000000000001'$$),
  'true', 'A resident can withdraw her own open request, and it is recorded as closed');
select is(pg_temp.error_as('20000000-0000-4000-8000-000000000001',
  $$update public.requests set subject = 'Changed' where id = '60000000-0000-4000-8000-000000000001'$$),
  'You can only withdraw your own request while it is open', 'A resident cannot rewrite a request after sending it');
select is(pg_temp.error_as('20000000-0000-4000-8000-000000000001',
  $$update public.requests set owner = '20000000-0000-4000-8000-000000000001', status = 'claimed' where id = '60000000-0000-4000-8000-000000000001'$$),
  'You can only withdraw your own request while it is open', 'A resident cannot claim her own request');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000001',
  $$update public.requests set covered_by_person_id = '10000000-0000-4000-8000-000000000001' where id = '60000000-0000-4000-8000-000000000004'$$),
  'denied', 'A resident cannot change another resident''s cover request directly (offering comes with the cover flow)');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000005',
  $$update public.requests set owner = '20000000-0000-4000-8000-000000000005', status = 'claimed' where id = '60000000-0000-4000-8000-000000000003'$$),
  'allowed', 'Housekeeping can claim a request in its inbox');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000005',
  $$update public.requests set owner = '20000000-0000-4000-8000-000000000005', status = 'claimed' where id = '60000000-0000-4000-8000-000000000001'$$),
  'denied', 'Housekeeping cannot claim a request sent to the office');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000004',
  $$update public.requests set owner = '20000000-0000-4000-8000-000000000004', status = 'claimed' where id = '60000000-0000-4000-8000-000000000003'$$),
  'allowed', 'The office can claim any request');

select is(pg_temp.error_as('20000000-0000-4000-8000-000000000005',
  $$update public.requests set about_person_id = '10000000-0000-4000-8000-000000000001' where id = '60000000-0000-4000-8000-000000000003'$$),
  'Who a request is from or about, its kind and its duty cannot change',
  'Housekeeping cannot change who a request is about, which would show it to someone else');
select is(pg_temp.error_as('20000000-0000-4000-8000-000000000005',
  $$update public.requests set route_to = 'admin' where id = '60000000-0000-4000-8000-000000000003'$$),
  'Only the office can move a request to another inbox', 'Housekeeping cannot move a request to the office inbox');

-- Conversations
select is(pg_temp.count_as('20000000-0000-4000-8000-000000000001',
  $$select count(*) from public.request_messages where request_id = '60000000-0000-4000-8000-000000000004'$$), 0::bigint,
  'A resident sees another resident''s open cover request but not why she asked');
select is(pg_temp.count_as('20000000-0000-4000-8000-000000000001',
  $$select count(*) from public.request_messages where request_id in ('60000000-0000-4000-8000-000000000001', '60000000-0000-4000-8000-000000000005')$$), 2::bigint,
  'A resident reads the conversation on her own request and on a message sent to her');
select is(pg_temp.count_as('20000000-0000-4000-8000-000000000005',
  $$select count(*) from public.request_messages where request_id = '60000000-0000-4000-8000-000000000001'$$), 0::bigint,
  'Housekeeping cannot read conversations in the office inbox');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000001',
  $$insert into public.request_messages (request_id, author, body) values ('60000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'Test reply')$$),
  'allowed', 'A resident can reply on her own request');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000001',
  $$insert into public.request_messages (request_id, author, body) values ('60000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000001', 'Test reply')$$),
  'denied', 'A resident cannot write into someone else''s conversation');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000001',
  $$insert into public.request_messages (request_id, author, body) values ('60000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002', 'Test reply')$$),
  'denied', 'Nobody can write in someone else''s name');

select * from finish();
rollback;
