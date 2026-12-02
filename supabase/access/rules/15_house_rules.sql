-- Rule tests: notices, events, laundry, photos, notifications, settings and the functions the
-- browser may call. Fixture notices: 4 live, 1 expired.
begin;
create extension if not exists pgtap with schema extensions;
select plan(15);

-- @fixture

select is(pg_temp.count_as('20000000-0000-4000-8000-000000000001', 'select count(*) from public.notices'), 4::bigint,
  'A resident sees live notices only; expired ones disappear by themselves');
select is(pg_temp.count_as('20000000-0000-4000-8000-000000000006', 'select count(*) from public.notices'), 4::bigint,
  'The cook sees live notices only');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000007',
  $$insert into public.notices (title, expires_at, created_by, important) values ('Test', '2100-01-01', '20000000-0000-4000-8000-000000000007', true)$$),
  'denied', 'The committee login cannot mark a notice important, because important notices cannot be switched off');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000005',
  $$insert into public.notices (title, expires_at, created_by, important) values ('Test', '2100-01-01', '20000000-0000-4000-8000-000000000005', true)$$),
  'allowed', 'Housekeeping can post an important notice');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000005',
  $$insert into public.notices (title, expires_at, created_by) values ('Test', '2100-01-01', '20000000-0000-4000-8000-000000000004')$$),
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

select ok(
  not has_function_privilege('anon', 'public.set_my_usual_week(jsonb)', 'execute')
  and not has_function_privilege('anon', 'public.set_away(date, date)', 'execute')
  and not has_function_privilege('anon', 'public.cancel_away(uuid)', 'execute'),
  'A signed out visitor cannot call the meal functions');

select * from finish();
rollback;
