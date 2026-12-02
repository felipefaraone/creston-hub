-- Rule tests: nobody can move a row to another person or login (review of 2 December 2026).
-- The matrix tests change rows without changing anything; these change who a row belongs to.
begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

-- @fixture

select is(pg_temp.attempt('20000000-0000-4000-8000-000000000001',
  $$update public.rsvps set person_id = '10000000-0000-4000-8000-000000000002' where person_id = '10000000-0000-4000-8000-000000000001'$$),
  'denied', 'A resident cannot hand her event answer to someone else');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000001',
  $$insert into public.rsvps (event_id, person_id, response) values ('80000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002', 'no') on conflict (event_id, person_id) do update set response = 'no'$$),
  'denied', 'A resident cannot overwrite another resident''s event answer');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000001',
  $$update public.requests set created_by = '20000000-0000-4000-8000-000000000002' where id = '60000000-0000-4000-8000-000000000001'$$),
  'denied', 'A resident cannot pass her request off as someone else''s');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000001',
  $$update public.request_messages set author = '20000000-0000-4000-8000-000000000002' where request_id = '60000000-0000-4000-8000-000000000001'$$),
  'denied', 'Nobody can change who wrote a message');
select is(pg_temp.error_as('20000000-0000-4000-8000-000000000001',
  $$update public.meal_overrides set person_id = '10000000-0000-4000-8000-000000000002' where person_id = '10000000-0000-4000-8000-000000000001' and on_date = '2099-01-10'$$),
  'A mark cannot be moved to another day or meal', 'A resident cannot move her meal mark onto someone else');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000001',
  $$update public.guest_meals set host_person_id = '10000000-0000-4000-8000-000000000002' where host_person_id = '10000000-0000-4000-8000-000000000001'$$),
  'denied', 'A resident cannot pass her guest on to another host');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000001',
  $$update public.notice_reads set account_id = '20000000-0000-4000-8000-000000000002' where account_id = '20000000-0000-4000-8000-000000000001'$$),
  'denied', 'A read mark cannot be moved to another login');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000001',
  $$update public.notification_prefs set account_id = '20000000-0000-4000-8000-000000000002' where account_id = '20000000-0000-4000-8000-000000000001'$$),
  'denied', 'A notification switch cannot be moved to another login');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000001',
  $$update public.push_subscriptions set account_id = '20000000-0000-4000-8000-000000000002' where account_id = '20000000-0000-4000-8000-000000000001'$$),
  'denied', 'A device cannot be moved to another login');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000001',
  $$update public.laundry_bookings set person_id = '10000000-0000-4000-8000-000000000002' where person_id = '10000000-0000-4000-8000-000000000001'$$),
  'denied', 'A laundry booking cannot be handed to someone else');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000001',
  $$update public.photo_queue set person_id = '10000000-0000-4000-8000-000000000002' where person_id = '10000000-0000-4000-8000-000000000001'$$),
  'denied', 'A photo request cannot be moved to someone else');

select * from finish();
rollback;
