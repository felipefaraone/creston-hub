-- Rule tests: the directory, private details and logins. Invented data only.
-- Accounts: aR1 ...0001 resident, aR2 ...0002 resident, aRX ...0003 left, aA ...0004 office,
-- aH ...0005 housekeeping, aC ...0006 cook, aM ...0007 committee.
begin;
create extension if not exists pgtap with schema extensions;
select plan(21);

-- @fixture

select is(pg_temp.count_as('20000000-0000-4000-8000-000000000001', 'select count(*) from public.people'), 6::bigint,
  'A resident sees everyone active in the directory, not people who have left');
select is(pg_temp.count_as('20000000-0000-4000-8000-000000000005', 'select count(*) from public.people'), 6::bigint,
  'Housekeeping does not see people who have left in the directory');
select is(pg_temp.count_as('20000000-0000-4000-8000-000000000006', 'select count(*) from public.people'), 6::bigint,
  'The cook does not see people who have left');
select is(pg_temp.count_as('20000000-0000-4000-8000-000000000007', 'select count(*) from public.people'), 6::bigint,
  'The committee login sees the directory but not people who have left');
select is(pg_temp.count_as('20000000-0000-4000-8000-000000000004',
  $$select count(*) from public.people where id = '10000000-0000-4000-8000-000000000003'$$), 1::bigint,
  'The office still sees people who have left');

select is(pg_temp.attempt('20000000-0000-4000-8000-000000000001',
  $$update public.people set nickname = 'Tess', birthday_day = 3, birthday_month = 7 where id = '10000000-0000-4000-8000-000000000001'$$),
  'allowed', 'A resident can change her nickname and birthday');
select is(pg_temp.error_as('20000000-0000-4000-8000-000000000001',
  $$update public.people set full_name = 'Someone Else' where id = '10000000-0000-4000-8000-000000000001'$$),
  'Only your nickname and birthday can be changed here', 'A resident cannot change her full name, which is the college record');
select is(pg_temp.error_as('20000000-0000-4000-8000-000000000001',
  $$update public.people set photo_path = 'test/unapproved.jpg' where id = '10000000-0000-4000-8000-000000000001'$$),
  'Only your nickname and birthday can be changed here', 'A resident cannot set her own photo without office approval');
select is(pg_temp.error_as('20000000-0000-4000-8000-000000000001',
  $$update public.people set corridor_id = null where id = '10000000-0000-4000-8000-000000000001'$$),
  'Only your nickname and birthday can be changed here', 'A resident cannot move herself to another corridor');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000004',
  $$update public.people set full_name = 'Test Resident Renamed' where id = '10000000-0000-4000-8000-000000000002'$$),
  'allowed', 'The office can correct a full name');

select is(pg_temp.attempt('20000000-0000-4000-8000-000000000001',
  $$update public.person_details set mobile = '+61411111111' where person_id = '10000000-0000-4000-8000-000000000001'$$),
  'allowed', 'A resident can change her mobile');
select is(pg_temp.error_as('20000000-0000-4000-8000-000000000001',
  $$update public.person_details set room = 'T9' where person_id = '10000000-0000-4000-8000-000000000001'$$),
  'Only your mobile and whether you share it can be changed here', 'A resident cannot change her own room');
select is(pg_temp.error_as('20000000-0000-4000-8000-000000000001',
  $$update public.person_details set under18 = true where person_id = '10000000-0000-4000-8000-000000000001'$$),
  'Only your mobile and whether you share it can be changed here', 'A resident cannot change her own under 18 flag');
select is(pg_temp.count_as('20000000-0000-4000-8000-000000000001',
  $$select count(*) from public.person_details where room is not null$$), 1::bigint,
  'A resident sees only her own room number');
select is(pg_temp.count_as('20000000-0000-4000-8000-000000000006',
  $$select count(*) from public.person_details where room is not null$$), 0::bigint,
  'The cook sees no room numbers');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000001',
  $$update public.accounts set kind = 'admin' where id = '20000000-0000-4000-8000-000000000001'$$),
  'denied', 'A resident cannot make herself an admin');

select is(pg_temp.count_as('20000000-0000-4000-8000-000000000005', 'select count(*) from public.person_details'), 5::bigint,
  'Housekeeping reads the private details of everyone still in the house');
select is(pg_temp.count_as('20000000-0000-4000-8000-000000000006', 'select count(*) from public.person_diets'), 2::bigint,
  'The cook reads the dietary codes of everyone still in the house');
select is(pg_temp.count_as('20000000-0000-4000-8000-000000000005',
  $$select count(*) from public.person_details where person_id = '10000000-0000-4000-8000-000000000003'$$), 0::bigint,
  'Housekeeping cannot see the mobile or room of someone who has left');
select is(pg_temp.count_as('20000000-0000-4000-8000-000000000006',
  $$select count(*) from public.person_diets where person_id = '10000000-0000-4000-8000-000000000003'$$), 0::bigint,
  'The cook cannot see the dietary code of someone who has left');
select is(pg_temp.count_as('20000000-0000-4000-8000-000000000004',
  $$select count(*) from public.person_details where person_id = '10000000-0000-4000-8000-000000000003'$$), 1::bigint,
  'The office keeps the details of someone who has left for the retention period');

select * from finish();
rollback;
