-- Rule tests: offboarding (doc 05 §5, doc 08 CH6). The flat access model is only as good as the
-- action that removes someone the day she leaves. Deactivation must work at once, with no
-- dependence on her session ending.
begin;
create extension if not exists pgtap with schema extensions;
select plan(17);

-- @fixture

select is(
  (select sum(pg_temp.count_as('20000000-0000-4000-8000-000000000003', format('select count(*) from public.%I', c.relname)))
   from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'),
  0::numeric,
  'Someone who has left reads nothing in any table, even with a session still open');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000003',
  $$insert into public.requests (kind, route_to, subject, created_by) values ('message', 'admin', 'Test', '20000000-0000-4000-8000-000000000003')$$),
  'denied', 'Someone who has left cannot ask anything');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000003',
  $$insert into public.meal_overrides (person_id, on_date, meal, eating, variant) values ('10000000-0000-4000-8000-000000000003', '2099-02-10', 'lunch', true, 'normal')$$),
  'denied', 'Someone who has left cannot mark a meal');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000003', null,
  $$select public.set_away('2099-05-01', '2099-05-02')::text$$),
  'error: Only an active resident can do this', 'Someone who has left cannot set away dates');
select is(
  (select sum(pg_temp.count_as('20000000-0000-4000-8000-000000000008', format('select count(*) from public.%I', c.relname)))
   from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'),
  0::numeric,
  'Someone signed in to Supabase but never given a login by the office reads nothing');

select is(pg_temp.attempt('20000000-0000-4000-8000-000000000003',
  $$insert into public.rsvps (event_id, person_id, response) values ('80000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000003', 'yes')$$),
  'denied', 'Someone who has left cannot answer an event');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000003',
  $$insert into public.laundry_bookings (person_id, machine, on_date, starts_at, ends_at) values ('10000000-0000-4000-8000-000000000003', 'dryer', (now() at time zone 'Australia/Sydney')::date + 1, '22:00', '22:30')$$),
  'denied', 'Someone who has left cannot book the laundry');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000003',
  $$insert into public.push_subscriptions (account_id, endpoint, p256dh, auth_key) values ('20000000-0000-4000-8000-000000000003', 'https://push.example.test/left', 'k', 'a')$$),
  'denied', 'Someone who has left cannot register a device for notifications');

update public.people set active = false, deactivated_at = now() where id = '10000000-0000-4000-8000-000000000002';
select is(pg_temp.count_as('20000000-0000-4000-8000-000000000002', 'select count(*) from public.people'), 0::bigint,
  'Deactivating a resident takes effect immediately, not when her session ends');
select is(pg_temp.count_as('20000000-0000-4000-8000-000000000001',
  $$select count(*) from public.people where id = '10000000-0000-4000-8000-000000000002'$$), 0::bigint,
  'Once deactivated, she disappears from everyone else''s directory');

select is((select count(*) from public.assignments where person_id = '10000000-0000-4000-8000-000000000002'), 0::bigint,
  'Deactivating a resident removes her future duties');
select is((select count(*) from public.laundry_bookings where person_id = '10000000-0000-4000-8000-000000000002'), 0::bigint,
  'Deactivating a resident frees her laundry slots');
select is((select count(*) from public.push_subscriptions where account_id = '20000000-0000-4000-8000-000000000002'), 0::bigint,
  'Deactivating a resident stops notifications to her devices');

-- Review L3 (M3): once she has left, housekeeping and the cook stop reading her meal rows; the
-- office keeps them for the retention period.
select is(
  pg_temp.count_as('20000000-0000-4000-8000-000000000005', $$select (select count(*) from public.absences where person_id = '10000000-0000-4000-8000-000000000002')
    + (select count(*) from public.meal_overrides where person_id = '10000000-0000-4000-8000-000000000002')
    + (select count(*) from public.meal_patterns where person_id = '10000000-0000-4000-8000-000000000002')
    + (select count(*) from public.guest_meals where host_person_id = '10000000-0000-4000-8000-000000000002')$$),
  0::bigint, 'Housekeeping no longer reads the away dates, meals or guests of someone who has left');
select is(
  pg_temp.count_as('20000000-0000-4000-8000-000000000006', $$select (select count(*) from public.meal_patterns where person_id = '10000000-0000-4000-8000-000000000002')
    + (select count(*) from public.guest_meals where host_person_id = '10000000-0000-4000-8000-000000000002')$$),
  0::bigint, 'The cook no longer reads the usual week or guests of someone who has left');
select ok(
  pg_temp.count_as('20000000-0000-4000-8000-000000000004', $$select (select count(*) from public.absences where person_id = '10000000-0000-4000-8000-000000000002')
    + (select count(*) from public.meal_overrides where person_id = '10000000-0000-4000-8000-000000000002')
    + (select count(*) from public.meal_patterns where person_id = '10000000-0000-4000-8000-000000000002')$$) >= 2,
  'The office still reads them, for the retention period');

delete from public.accounts where id = '20000000-0000-4000-8000-000000000007';
select is(pg_temp.count_as('20000000-0000-4000-8000-000000000007', 'select count(*) from public.events'), 0::bigint,
  'Removing the committee login ends its access at once, for the yearly handover to a new committee');

select * from finish();
rollback;
