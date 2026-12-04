-- Rule tests: notices, events, laundry, photos, notifications, settings and the functions the
-- browser may call. Fixture notices: 4 live, 1 expired.
begin;
create extension if not exists pgtap with schema extensions;
select plan(28);

-- @fixture

select is(pg_temp.count_as('20000000-0000-4000-8000-000000000001', 'select count(*) from public.notices'), 4::bigint,
  'A resident sees live notices only; expired ones disappear by themselves');
select is(pg_temp.count_as('20000000-0000-4000-8000-000000000006', 'select count(*) from public.notices'), 4::bigint,
  'The cook sees live notices only');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000007',
  $$insert into public.notices (title, expires_at, created_by, important) values ('Test', now() + interval '30 days', '20000000-0000-4000-8000-000000000007', true)$$),
  'denied', 'The committee login cannot mark a notice important, because important notices cannot be switched off');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000005',
  $$insert into public.notices (title, expires_at, created_by, important) values ('Test', now() + interval '30 days', '20000000-0000-4000-8000-000000000005', true)$$),
  'allowed', 'Housekeeping can post an important notice');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000005',
  $$insert into public.notices (title, expires_at, created_by) values ('Test', now() + interval '30 days', '20000000-0000-4000-8000-000000000004')$$),
  'denied', 'Nobody can post a notice in someone else''s name');

select is(pg_temp.attempt('20000000-0000-4000-8000-000000000007',
  $$insert into public.events (title, starts_at, source, external_uid) values ('Test', '2100-01-01 18:00+11', 'google', 'test-uid')$$),
  'denied', 'Nobody can create an event that pretends to come from Google Calendar');
insert into public.events (id, title, starts_at, source, external_uid)
  values ('80000000-0000-4000-8000-000000000003', 'Test imported', '2099-04-01 18:00+11', 'google', 'test-imported');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000004',
  $$update public.events set title = 'Changed' where id = '80000000-0000-4000-8000-000000000003'$$),
  'denied', 'Imported Google Calendar events are changed in Google Calendar, not in the app');

select is(pg_temp.error_as('20000000-0000-4000-8000-000000000001',
  $$insert into public.laundry_bookings (person_id, machine, on_date, starts_at, ends_at) values ('10000000-0000-4000-8000-000000000001', 'dryer', '2000-01-05', '08:00', '08:30')$$),
  'That slot has already started', 'A resident cannot book a laundry slot that has already started');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000005',
  $$delete from public.laundry_bookings where person_id = '10000000-0000-4000-8000-000000000001'$$),
  'allowed', 'Housekeeping can free anyone''s laundry slot');

select is(pg_temp.attempt('20000000-0000-4000-8000-000000000001',
  $$insert into public.photo_queue (person_id, storage_path, status, reviewed_at) values ('10000000-0000-4000-8000-000000000001', 'test/self-approved.jpg', 'approved', now())$$),
  'denied', 'A resident cannot approve her own photo');

select is(pg_temp.attempt('20000000-0000-4000-8000-000000000001',
  $$update public.notifications set read_at = now() where account_id = '20000000-0000-4000-8000-000000000001'$$),
  'allowed', 'A member can mark her notifications read');
select is(pg_temp.error_as('20000000-0000-4000-8000-000000000001',
  $$update public.notifications set title = 'Changed' where account_id = '20000000-0000-4000-8000-000000000001'$$),
  'Notifications can only be marked as read', 'A member cannot change what a notification says');

select is(pg_temp.attempt('20000000-0000-4000-8000-000000000005',
  $$update public.settings set value = '{"days_before": 0, "at": "11:00"}' where key = 'meal.lunch.closes'$$),
  'denied', 'Only the office changes a meal deadline');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000004',
  $$update public.settings set value = '{"days_before": 0, "at": "11:00"}' where key = 'meal.lunch.closes'$$),
  'allowed', 'The office can change a meal deadline without a code change');

-- Settings are checked, and a broken one closes rather than opens.
select is(pg_temp.error_as('20000000-0000-4000-8000-000000000004',
  $$update public.settings set value = '{"days_before": 1}' where key = 'meal.dinner.closes'$$),
  'A meal deadline needs days_before (0 to 7) and a time like 09:00', 'A meal deadline without a time is refused');
select is(pg_temp.error_as('20000000-0000-4000-8000-000000000004',
  $$update public.settings set value = 'null' where key = 'guest.notice_days'$$),
  'Guest notice must be a whole number of days, 0 to 30', 'Guest notice cannot be left blank');
select is(pg_temp.error_as('20000000-0000-4000-8000-000000000004',
  $$update public.settings set key = 'college.tz' where key = 'college.timezone'$$),
  'A setting''s name cannot change', 'A setting cannot be renamed, which would silently switch it off');
delete from public.settings where key = 'meal.dinner.closes';
select is(pg_temp.error_as('20000000-0000-4000-8000-000000000001',
  $$insert into public.meal_overrides (person_id, on_date, meal, eating, variant) values ('10000000-0000-4000-8000-000000000001', '2099-02-10', 'dinner', true, 'normal')$$),
  'This meal has closed', 'If a deadline is missing, the meal is treated as closed, never open');

-- Laundry limits
select is(pg_temp.error_as('20000000-0000-4000-8000-000000000001',
  $$insert into public.laundry_bookings (person_id, machine, on_date, starts_at, ends_at) values ('10000000-0000-4000-8000-000000000001', 'dryer', (now() at time zone 'Australia/Sydney')::date + 8, '08:00', '08:30')$$),
  'Laundry can be booked up to 7 days ahead', 'A resident books the laundry at most a week ahead');
select is(pg_temp.error_as('20000000-0000-4000-8000-000000000001',
  $$insert into public.laundry_bookings (person_id, machine, on_date, starts_at, ends_at) values
      ('10000000-0000-4000-8000-000000000001', 'dryer', (now() at time zone 'Australia/Sydney')::date + 1, '08:00', '08:30'),
      ('10000000-0000-4000-8000-000000000001', 'dryer', (now() at time zone 'Australia/Sydney')::date + 1, '09:00', '09:30'),
      ('10000000-0000-4000-8000-000000000001', 'dryer', (now() at time zone 'Australia/Sydney')::date + 1, '10:00', '10:30'),
      ('10000000-0000-4000-8000-000000000001', 'dryer', (now() at time zone 'Australia/Sydney')::date + 1, '11:00', '11:30')$$),
  'You can hold at most 4 upcoming laundry bookings', 'One resident cannot hold more than four upcoming laundry bookings');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000005',
  $$insert into public.laundry_bookings (person_id, machine, on_date, starts_at, ends_at) values ('10000000-0000-4000-8000-000000000002', 'dryer', (now() at time zone 'Australia/Sydney')::date + 20, '08:00', '08:30')$$),
  'denied', 'Housekeeping frees slots but does not book them');

-- Notices, events, photos, audit log
select ok(pg_temp.error_as('20000000-0000-4000-8000-000000000004',
  $$insert into public.notices (title, expires_at, created_by) values ('Test', '2099-01-01', '20000000-0000-4000-8000-000000000004')$$)
  like '%notices_expire_within_a_year%',
  'A notice must expire within a year, so the board cannot fill with permanent notices');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000007',
  $$update public.events set title = 'Changed' where id = '80000000-0000-4000-8000-000000000001'$$),
  'denied', 'The committee login cannot change an event the office put on');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000007',
  $$insert into public.events (title, starts_at, created_by) values ('Test', '2100-01-01 18:00+11', '20000000-0000-4000-8000-000000000004')$$),
  'denied', 'Nobody can put on an event in someone else''s name');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000001',
  $$insert into public.photo_queue (person_id, storage_path) values ('10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001/photo.jpg')$$),
  'denied', 'A photo is asked for only through submit_my_photo, which checks the file is hers (M5)');
select ok(not has_table_privilege('service_role', 'public.audit_log', 'TRUNCATE'),
  'The scheduled jobs cannot empty the audit log');
select throws_ok('truncate public.audit_log', '42501', 'audit_log is append only',
  'Even the database owner cannot empty the audit log in one go');

select ok(
  not has_function_privilege('anon', 'public.set_my_usual_week(jsonb)', 'execute')
  and not has_function_privilege('anon', 'public.set_away(date, date)', 'execute')
  and not has_function_privilege('anon', 'public.cancel_away(uuid)', 'execute'),
  'A signed out visitor cannot call the meal functions');

select * from finish();
rollback;
