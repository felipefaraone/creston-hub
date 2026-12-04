-- Retention (doc 05 §6): what goes, what stays, and how a leaver is anonymised. All rows are invented.
begin;
create extension if not exists pgtap with schema extensions;
select plan(21);

insert into auth.users (id) values
  ('77000000-0000-4000-8000-00000000000a'), ('77000000-0000-4000-8000-00000000000b'),
  ('77000000-0000-4000-8000-00000000000c');

-- A is in the house; B left 13 months ago; C left 2 months ago.
insert into public.people (id, full_name, nickname, active, deactivated_at, birthday_day, birthday_month) values
  ('67000000-0000-4000-8000-00000000000a', 'Test Resident A', null, true, null, 3, 5),
  ('67000000-0000-4000-8000-00000000000b', 'Test Left Long Ago', 'Bee', false, now() - interval '13 months', 9, 9),
  ('67000000-0000-4000-8000-00000000000c', 'Test Left Lately', null, false, now() - interval '2 months', 1, 2);
insert into public.accounts (id, kind, person_id) values
  ('77000000-0000-4000-8000-00000000000a', 'resident', '67000000-0000-4000-8000-00000000000a'),
  ('77000000-0000-4000-8000-00000000000b', 'resident', '67000000-0000-4000-8000-00000000000b'),
  ('77000000-0000-4000-8000-00000000000c', 'resident', '67000000-0000-4000-8000-00000000000c');
insert into public.person_details (person_id, email, room) values
  ('67000000-0000-4000-8000-00000000000b', 'bee@example.test', '12'),
  ('67000000-0000-4000-8000-00000000000c', 'cee@example.test', '14');
insert into public.person_diets (person_id, diet) values ('67000000-0000-4000-8000-00000000000b', 'halal');

-- Notices: one down 13 months ago, one down 2 months ago.
insert into public.notices (title, body, published_at, expires_at) values
  ('Test old notice', 'x', now() - interval '14 months', now() - interval '13 months'),
  ('Test recent notice', 'x', now() - interval '3 months', now() - interval '2 months');

-- Requests: closed 25 months ago, closed 3 months ago, open for 30 months.
insert into public.requests (kind, status, created_by, route_to, subject, created_at, closed_at) values
  ('other', 'done', '77000000-0000-4000-8000-00000000000a', 'admin', 'Test closed long ago', now() - interval '26 months', now() - interval '25 months'),
  ('other', 'done', '77000000-0000-4000-8000-00000000000a', 'admin', 'Test closed lately', now() - interval '4 months', now() - interval '3 months'),
  ('other', 'open', '77000000-0000-4000-8000-00000000000a', 'admin', 'Test still open', now() - interval '30 months', null);

-- Events with answers: 25 months ago and 1 month ago.
insert into public.events (id, title, starts_at, source) values
  ('97000000-0000-4000-8000-000000000001', 'Test old event', now() - interval '25 months', 'app'),
  ('97000000-0000-4000-8000-000000000002', 'Test recent event', now() - interval '1 month', 'app');
insert into public.rsvps (event_id, person_id, response) values
  ('97000000-0000-4000-8000-000000000001', '67000000-0000-4000-8000-00000000000a', 'yes'),
  ('97000000-0000-4000-8000-000000000002', '67000000-0000-4000-8000-00000000000a', 'yes');

-- Meals: a mark and a guest 13 months ago, and this week.
insert into public.meal_overrides (person_id, on_date, meal, eating, variant) values
  ('67000000-0000-4000-8000-00000000000a', current_date - 400, 'dinner', true, 'normal'),
  ('67000000-0000-4000-8000-00000000000a', current_date - 2, 'dinner', true, 'normal');
-- Guests in the past cannot be asked for, so these aged rows skip the triggers.
set local session_replication_role = replica;
insert into public.requests (id, kind, status, created_by, route_to, subject) values
  ('98000000-0000-4000-8000-000000000001', 'guest', 'open', '77000000-0000-4000-8000-00000000000a', 'housekeeping', 'Test guest old'),
  ('98000000-0000-4000-8000-000000000002', 'guest', 'open', '77000000-0000-4000-8000-00000000000a', 'housekeeping', 'Test guest new');
insert into public.guest_meals (request_id, host_person_id, on_date, meal, guests, guest_names, status) values
  ('98000000-0000-4000-8000-000000000001', '67000000-0000-4000-8000-00000000000a', current_date - 400, 'dinner', 1, 'Test Guest Old', 'confirmed'),
  ('98000000-0000-4000-8000-000000000002', '67000000-0000-4000-8000-00000000000a', current_date - 2, 'dinner', 1, 'Test Guest New', 'confirmed');
set local session_replication_role = origin;

-- Notifications: 13 months and 1 day old.
insert into public.notifications (account_id, kind, title, body, link_path, created_at) values
  ('77000000-0000-4000-8000-00000000000a', 'request_reply', 'Test old', 'x', '/help', now() - interval '13 months'),
  ('77000000-0000-4000-8000-00000000000a', 'request_reply', 'Test new', 'x', '/help', now() - interval '1 day');

-- Audit rows: 25 months and 1 month old.
insert into public.audit_log (at, table_name, row_id, action) values
  (now() - interval '25 months', 'settings', 'test-old', 'update'),
  (now() - interval '1 month', 'settings', 'test-new', 'update');

select lives_ok($$ select private.apply_retention() $$, 'The retention job runs');

select is((select count(*) from public.notices where title = 'Test old notice'), 0::bigint,
  'A notice is deleted twelve months after it came down');
select is((select count(*) from public.notices where title = 'Test recent notice'), 1::bigint,
  'A notice down for less than twelve months stays');
select is((select count(*) from public.requests where subject = 'Test closed long ago'), 0::bigint,
  'A request closed more than 24 months ago is deleted');
select is((select count(*) from public.requests where subject in ('Test closed lately', 'Test still open')), 2::bigint,
  'A request closed lately, or still open, stays');
select is((select count(*) from public.rsvps where event_id = '97000000-0000-4000-8000-000000000001'), 0::bigint,
  'Answers to an event more than 24 months ago are deleted with it');
select is((select count(*) from public.rsvps where event_id = '97000000-0000-4000-8000-000000000002'), 1::bigint,
  'Answers to a recent event stay');
select is((select count(*) from public.meal_overrides where person_id = '67000000-0000-4000-8000-00000000000a'), 1::bigint,
  'Meal marks older than twelve months are deleted, recent ones stay');
select is((select string_agg(guest_names, ',') from public.guest_meals), 'Test Guest New',
  'A guest''s name is deleted after twelve months');
select is((select string_agg(title, ',') from public.notifications where account_id = '77000000-0000-4000-8000-00000000000a'),
  'Test new', 'Notifications older than twelve months are deleted');
select is((select string_agg(row_id, ',') from public.audit_log where row_id like 'test-%'), 'test-new',
  'The audit log keeps 24 months');

-- The leaver of 13 months ago is anonymised; the leaver of 2 months ago is not yet.
select is((select full_name from public.people where id = '67000000-0000-4000-8000-00000000000b'), 'Former member',
  'Twelve months after she left, her name is gone');
select is((select row(nickname, birthday_day, birthday_month)::text from public.people where id = '67000000-0000-4000-8000-00000000000b'),
  '(,,)', 'Her nickname and birthday are gone');
select is((select count(*) from public.person_details where person_id = '67000000-0000-4000-8000-00000000000b'), 0::bigint,
  'Her email and room are gone');
select is((select count(*) from public.person_diets where person_id = '67000000-0000-4000-8000-00000000000b'), 0::bigint,
  'Her dietary code is gone');
select is((select count(*) from auth.users where id = '77000000-0000-4000-8000-00000000000b'), 0::bigint,
  'Her sign in is deleted');
select is((select count(*) from public.accounts where id = '77000000-0000-4000-8000-00000000000b'), 0::bigint,
  'and with it her login');
select is((select full_name from public.people where id = '67000000-0000-4000-8000-00000000000c'), 'Test Left Lately',
  'Someone who left two months ago keeps her record for now');
select is((select count(*) from public.person_details where person_id = '67000000-0000-4000-8000-00000000000c'), 1::bigint,
  'and her details, for the office');
select is((select full_name from public.people where id = '67000000-0000-4000-8000-00000000000a'), 'Test Resident A',
  'Someone still in the house is untouched');

select is((private.apply_retention() ->> 'anonymised')::int, 0, 'Running again changes nothing more');

select * from finish();
rollback;
