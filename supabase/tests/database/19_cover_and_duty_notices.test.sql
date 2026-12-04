-- M3 item 1: the cover flow (003 §3) and the notifications for duties and requests (doc 16).
-- Duties in March 2099 so they are always in the future. All rows are invented.
begin;
create extension if not exists pgtap with schema extensions;
select plan(55);

insert into auth.users (id) values
  ('72000000-0000-4000-8000-00000000000a'), ('72000000-0000-4000-8000-00000000000b'),
  ('72000000-0000-4000-8000-00000000000c'), ('72000000-0000-4000-8000-00000000000d'),
  ('72000000-0000-4000-8000-00000000000e'), ('72000000-0000-4000-8000-00000000000f');

-- A asks, B covers, C has cover requests switched off, D has left, E the office, F housekeeping.
insert into public.people (id, full_name, active, deactivated_at) values
  ('62000000-0000-4000-8000-00000000000a', 'Test Resident A', true, null),
  ('62000000-0000-4000-8000-00000000000b', 'Test Resident B', true, null),
  ('62000000-0000-4000-8000-00000000000c', 'Test Resident C', true, null),
  ('62000000-0000-4000-8000-00000000000d', 'Test Left', false, now()),
  ('62000000-0000-4000-8000-00000000000e', 'Test Office', true, null),
  ('62000000-0000-4000-8000-00000000000f', 'Test Housekeeping', true, null);

insert into public.accounts (id, kind, person_id) values
  ('72000000-0000-4000-8000-00000000000a', 'resident', '62000000-0000-4000-8000-00000000000a'),
  ('72000000-0000-4000-8000-00000000000b', 'resident', '62000000-0000-4000-8000-00000000000b'),
  ('72000000-0000-4000-8000-00000000000c', 'resident', '62000000-0000-4000-8000-00000000000c'),
  ('72000000-0000-4000-8000-00000000000d', 'resident', '62000000-0000-4000-8000-00000000000d'),
  ('72000000-0000-4000-8000-00000000000e', 'admin', '62000000-0000-4000-8000-00000000000e'),
  ('72000000-0000-4000-8000-00000000000f', 'housekeeping', '62000000-0000-4000-8000-00000000000f');

insert into public.notification_prefs (account_id, kind, enabled) values
  ('72000000-0000-4000-8000-00000000000c', 'cover_requested', false);

-- Drafts: A on reception twice, B on night phone, A on a kitchen shift.
insert into public.assignments (id, duty_type_id, person_id, on_date, starts_at, ends_at)
select v.id::uuid, d.id, v.person::uuid, v.on_date::date, v.starts_at::time, v.ends_at::time
from (values
  ('52000000-0000-4000-8000-000000000001', 'reception', '62000000-0000-4000-8000-00000000000a', '2099-03-02', '10:00', '11:00'),
  ('52000000-0000-4000-8000-000000000002', 'reception', '62000000-0000-4000-8000-00000000000a', '2099-03-09', '10:00', '11:00'),
  ('52000000-0000-4000-8000-000000000003', 'night_phone', '62000000-0000-4000-8000-00000000000b', '2099-03-02', null, null)
) as v (id, key, person, on_date, starts_at, ends_at)
join public.duty_types d on d.key = v.key;

insert into public.assignments (id, duty_type_id, person_id, on_date, starts_at, ends_at)
select '52000000-0000-4000-8000-000000000004', id, '62000000-0000-4000-8000-00000000000a', '2099-03-03', '16:00', '18:00'
from public.duty_types where key = 'kitchen_shift';

create function pg_temp.as_account(account text, stmt text) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', account, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  execute stmt;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
exception when others then
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  raise;
end;
$$;

create function pg_temp.notes(account text, kind_ text) returns setof text
language sql as $$
  select title || ' / ' || coalesce(body, '') from public.notifications
  where account_id = account::uuid and kind::text = kind_
  order by created_at, title, body
$$;

-- ---- rosters --------------------------------------------------------------------

select pg_temp.as_account('72000000-0000-4000-8000-00000000000e', $$
  update public.assignments set published_at = now()
  where id in ('52000000-0000-4000-8000-000000000001', '52000000-0000-4000-8000-000000000002',
               '52000000-0000-4000-8000-000000000003') $$);

select results_eq(
  $$ select * from pg_temp.notes('72000000-0000-4000-8000-00000000000a', 'roster_changed') $$,
  $$ values ('Roster published / Your duties are on Today.') $$,
  'Publishing a roster tells each resident once, however many of her duties it holds'
);
select results_eq(
  $$ select * from pg_temp.notes('72000000-0000-4000-8000-00000000000b', 'roster_changed') $$,
  $$ values ('Roster published / Your duties are on Today.') $$,
  'Everyone on the published roster is told'
);
select is_empty(
  $$ select 1 from public.notifications where kind = 'roster_changed'
     and account_id not in ('72000000-0000-4000-8000-00000000000a', '72000000-0000-4000-8000-00000000000b') $$,
  'Nobody off the roster is told, and drafts tell nobody'
);

select pg_temp.as_account('72000000-0000-4000-8000-00000000000e', $$
  update public.assignments set on_date = '2099-03-10' where id = '52000000-0000-4000-8000-000000000002' $$);
select pg_temp.as_account('72000000-0000-4000-8000-00000000000e', $$
  delete from public.assignments where id = '52000000-0000-4000-8000-000000000002' $$);

select results_eq(
  $$ select n from pg_temp.notes('72000000-0000-4000-8000-00000000000a', 'roster_changed') as n where n not like 'Roster%' $$,
  $$ values ('A duty changed / Now Reception, Tuesday 10 March, 10am to 11am.'),
            ('A duty was removed / Reception, Tuesday 10 March.') $$,
  'Moving or removing a published duty tells her what and when'
);

-- ---- asking for cover -------------------------------------------------------------

select pg_temp.as_account('72000000-0000-4000-8000-00000000000a', $$
  insert into public.requests (id, kind, created_by, route_to, assignment_id)
  values ('62100000-0000-4000-8000-000000000001', 'cover', '72000000-0000-4000-8000-00000000000a', 'admin',
          '52000000-0000-4000-8000-000000000001') $$);

select results_eq(
  $$ select * from pg_temp.notes('72000000-0000-4000-8000-00000000000b', 'cover_requested') $$,
  $$ values ('Someone needs cover / Reception, Monday 2 March, 10am to 11am.') $$,
  'Other residents hear that someone needs cover, with the duty and the day'
);
select is_empty(
  $$ select 1 from public.notifications where kind = 'cover_requested'
     and account_id <> '72000000-0000-4000-8000-00000000000b' $$,
  'Not the asker, not a resident who switched it off, not someone who has left, not staff'
);

-- ---- offering -----------------------------------------------------------------------

select throws_ok(
  $$ select pg_temp.as_account('72000000-0000-4000-8000-00000000000a',
       'select public.offer_cover(''62100000-0000-4000-8000-000000000001'')') $$,
  null, 'You cannot cover your own duty', 'She cannot offer to cover her own duty'
);
select throws_ok(
  $$ select pg_temp.as_account('72000000-0000-4000-8000-00000000000e',
       'select public.offer_cover(''62100000-0000-4000-8000-000000000001'')') $$,
  '42501', 'Only a resident can offer to cover', 'Staff cannot offer to cover'
);
select throws_ok(
  $$ select pg_temp.as_account('72000000-0000-4000-8000-00000000000d',
       'select public.offer_cover(''62100000-0000-4000-8000-000000000001'')') $$,
  '42501', 'Only a resident can offer to cover', 'Someone who has left cannot offer'
);

select lives_ok(
  $$ select pg_temp.as_account('72000000-0000-4000-8000-00000000000b',
       'select public.offer_cover(''62100000-0000-4000-8000-000000000001'')') $$,
  'Another resident can offer'
);
select results_eq(
  $$ select status::text, covered_by_person_id from public.requests where id = '62100000-0000-4000-8000-000000000001' $$,
  $$ values ('offered', '62000000-0000-4000-8000-00000000000b'::uuid) $$,
  'Her offer is recorded, and the duty is still the asker''s'
);
select is(
  (select person_id from public.assignments where id = '52000000-0000-4000-8000-000000000001'),
  '62000000-0000-4000-8000-00000000000a'::uuid,
  'Offering does not move the duty'
);
select throws_ok(
  $$ select pg_temp.as_account('72000000-0000-4000-8000-00000000000c',
       'select public.offer_cover(''62100000-0000-4000-8000-000000000001'')') $$,
  null, 'Someone else has already offered', 'First come, first served: a second offer is refused'
);

create temp table seen (who text, n bigint);
grant all on seen to authenticated;
select pg_temp.as_account('72000000-0000-4000-8000-00000000000c', $$
  insert into seen select 'c', count(*) from public.requests where id = '62100000-0000-4000-8000-000000000001' $$);
select pg_temp.as_account('72000000-0000-4000-8000-00000000000b', $$
  insert into seen select 'b', count(*) from public.requests where id = '62100000-0000-4000-8000-000000000001' $$);
select results_eq(
  $$ select who, n from seen order by who $$,
  $$ values ('b', 1::bigint), ('c', 0::bigint) $$,
  'Once someone has offered, other residents no longer see the request; the one who offered still does'
);

select pg_temp.as_account('72000000-0000-4000-8000-00000000000b', $$
  update public.requests set status = 'done' where id = '62100000-0000-4000-8000-000000000001' $$);
select is(
  (select status::text from public.requests where id = '62100000-0000-4000-8000-000000000001'), 'offered',
  'The resident who offered cannot change the request herself'
);

-- ---- confirming -------------------------------------------------------------------

select throws_ok(
  $$ select pg_temp.as_account('72000000-0000-4000-8000-00000000000e',
       'update public.requests set status = ''done'' where id = ''62100000-0000-4000-8000-000000000001''') $$,
  null, 'Cover is confirmed with confirm_cover, which moves the duty',
  'The office cannot mark a cover done without moving the duty'
);
select throws_ok(
  $$ select pg_temp.as_account('72000000-0000-4000-8000-00000000000f',
       'select public.confirm_cover(''62100000-0000-4000-8000-000000000001'')') $$,
  '42501', 'Only whoever writes that roster can confirm cover',
  'Housekeeping cannot confirm cover for reception'
);
select throws_ok(
  $$ select pg_temp.as_account('72000000-0000-4000-8000-00000000000b',
       'select public.confirm_cover(''62100000-0000-4000-8000-000000000001'')') $$,
  '42501', 'Only whoever writes that roster can confirm cover',
  'The resident who offered cannot confirm her own offer'
);

select lives_ok(
  $$ select pg_temp.as_account('72000000-0000-4000-8000-00000000000e',
       'select public.confirm_cover(''62100000-0000-4000-8000-000000000001'')') $$,
  'The office confirms the cover'
);
select is(
  (select person_id from public.assignments where id = '52000000-0000-4000-8000-000000000001'),
  '62000000-0000-4000-8000-00000000000b'::uuid,
  'Confirming moves the duty to the resident who offered'
);
select results_eq(
  $$ select status::text, closed_at is not null, owner from public.requests where id = '62100000-0000-4000-8000-000000000001' $$,
  $$ values ('done', true, '72000000-0000-4000-8000-00000000000e'::uuid) $$,
  'The request is done, closed and owned by whoever confirmed it'
);
select results_eq(
  $$ select account_id::text, title || ' / ' || body from public.notifications where kind = 'cover_confirmed' order by account_id $$,
  $$ values ('72000000-0000-4000-8000-00000000000a', 'Cover confirmed / Reception, Monday 2 March, 10am to 11am. It is no longer yours.'),
            ('72000000-0000-4000-8000-00000000000b', 'Cover confirmed / Reception, Monday 2 March, 10am to 11am. It is yours now.') $$,
  'Both residents are told the cover is confirmed'
);
select is(
  (select count(*) from public.notifications where kind = 'roster_changed'
     and account_id in ('72000000-0000-4000-8000-00000000000a', '72000000-0000-4000-8000-00000000000b')),
  4::bigint,
  'A confirmed cover does not also send a roster change'
);

-- Kitchen shifts go to housekeeping.
select pg_temp.as_account('72000000-0000-4000-8000-00000000000f', $$
  update public.assignments set published_at = now() where id = '52000000-0000-4000-8000-000000000004' $$);
select pg_temp.as_account('72000000-0000-4000-8000-00000000000a', $$
  insert into public.requests (id, kind, created_by, route_to, assignment_id)
  values ('62100000-0000-4000-8000-000000000002', 'cover', '72000000-0000-4000-8000-00000000000a', 'admin',
          '52000000-0000-4000-8000-000000000004') $$);
select is(
  (select route_to::text from public.requests where id = '62100000-0000-4000-8000-000000000002'), 'housekeeping',
  'A cover for a kitchen shift goes to housekeeping, whatever the asker chose'
);
select pg_temp.as_account('72000000-0000-4000-8000-00000000000b',
  'select public.offer_cover(''62100000-0000-4000-8000-000000000002'')');
select lives_ok(
  $$ select pg_temp.as_account('72000000-0000-4000-8000-00000000000f',
       'select public.confirm_cover(''62100000-0000-4000-8000-000000000002'')') $$,
  'Housekeeping confirms cover for a kitchen shift'
);

-- ---- replies -------------------------------------------------------------------------

select pg_temp.as_account('72000000-0000-4000-8000-00000000000a', $$
  insert into public.requests (id, kind, created_by, route_to, subject)
  values ('62100000-0000-4000-8000-000000000003', 'car', '72000000-0000-4000-8000-00000000000a', 'admin',
          'Can I use the car on Saturday?') $$);
select pg_temp.as_account('72000000-0000-4000-8000-00000000000e', $$
  insert into public.request_messages (request_id, author, body)
  values ('62100000-0000-4000-8000-000000000003', '72000000-0000-4000-8000-00000000000e', 'Yes, keys at reception') $$);
select pg_temp.as_account('72000000-0000-4000-8000-00000000000a', $$
  insert into public.request_messages (request_id, author, body)
  values ('62100000-0000-4000-8000-000000000003', '72000000-0000-4000-8000-00000000000a', 'Thank you') $$);
select pg_temp.as_account('72000000-0000-4000-8000-00000000000e', $$
  update public.requests set status = 'declined', closed_at = now() where id = '62100000-0000-4000-8000-000000000003' $$);

select results_eq(
  $$ select * from pg_temp.notes('72000000-0000-4000-8000-00000000000a', 'request_reply') $$,
  $$ values ('The office declined it / Your request to use the car'),
            ('The office replied / Your request to use the car') $$,
  'She is told when the office replies or declines, in fixed words: never the message or the subject she typed'
);
select is_empty(
  $$ select 1 from public.notifications where kind = 'request_reply'
     and account_id <> '72000000-0000-4000-8000-00000000000a' $$,
  'Her own reply tells nobody; staff are not notified, their inbox is the list'
);

select pg_temp.as_account('72000000-0000-4000-8000-00000000000f', $$
  insert into public.requests (kind, created_by, about_person_id, route_to, subject)
  values ('message', '72000000-0000-4000-8000-00000000000f', '62000000-0000-4000-8000-00000000000b',
          'housekeeping', 'Your towels') $$);
select results_eq(
  $$ select * from pg_temp.notes('72000000-0000-4000-8000-00000000000b', 'request_reply') $$,
  $$ values ('Housekeeping sent you a message / Open Help to read it') $$,
  'A resident is told when housekeeping starts a conversation with her, without its subject'
);

-- ---- duty tomorrow ---------------------------------------------------------------------

select is(private.queue_duty_reminders(('2099-03-01 17:55'::timestamp at time zone 'Australia/Sydney')), 0,
  'Before the reminder time, nobody is reminded');
select is(private.queue_duty_reminders(('2099-03-01 18:05'::timestamp at time zone 'Australia/Sydney')), 1,
  'After the reminder time, each resident with duties tomorrow is reminded');
select results_eq(
  $$ select * from pg_temp.notes('72000000-0000-4000-8000-00000000000b', 'duty_tomorrow') $$,
  $$ values ('Reception, 10am to 11am and Night phone tomorrow / If you cannot do it, ask for cover on Today.') $$,
  'One reminder lists all her duties tomorrow, timed duties first'
);
select is(private.queue_duty_reminders(('2099-03-01 21:00'::timestamp at time zone 'Australia/Sydney')), 0,
  'She is reminded once per evening, however often the job runs');

select throws_ok(
  $$ update public.settings set value = '"6pm"' where key = 'duty.reminder_time' $$,
  '23514', 'This setting needs a time like 18:00', 'The reminder time must be a time like 18:00'
);
select throws_ok(
  $$ update public.settings set value = '"call Ana"' where key = 'night_phone.number' $$,
  '23514', 'The night phone must be a phone number, or empty', 'The night phone setting takes only a phone number'
);
delete from public.settings where key = 'duty.reminder_time';
select is(private.queue_duty_reminders(('2099-03-02 18:05'::timestamp at time zone 'Australia/Sydney')), 0,
  'Without a reminder time in settings, nobody is reminded');

select results_eq(
  $$ select schedule, command, active from cron.job where jobname = 'duty-reminders' $$,
  $$ values ('*/5 * * * *'::text, 'select private.queue_duty_reminders()'::text, true) $$,
  'The duty reminder runs every five minutes'
);

-- ---- fresh review fixes (M3) ------------------------------------------------------------
-- April 2099: A on reception 6, 7 and 9 April (the 9th a draft), a kitchen shift on the 8th, and
-- a reception long past.
insert into public.assignments (id, duty_type_id, person_id, on_date, starts_at, ends_at, published_at)
select v.id::uuid, d.id, '62000000-0000-4000-8000-00000000000a', v.on_date::date, '10:00', '11:00',
       case when v.draft then null else now() end
from (values
  ('53000000-0000-4000-8000-000000000001', 'reception', '2099-04-06', false),
  ('53000000-0000-4000-8000-000000000002', 'reception', '2099-04-07', false),
  ('53000000-0000-4000-8000-000000000003', 'kitchen_shift', '2099-04-08', false),
  ('53000000-0000-4000-8000-000000000004', 'reception', '2099-04-09', true),
  ('53000000-0000-4000-8000-000000000005', 'reception', '2000-01-03', false)
) as v (id, key, on_date, draft)
join public.duty_types d on d.key = v.key;

create function pg_temp.ask_cover(duty text, subject text default '') returns void
language sql as $$
  select pg_temp.as_account('72000000-0000-4000-8000-00000000000a', format(
    'insert into public.requests (kind, created_by, route_to, assignment_id, subject) values (%L, %L, %L, %L, %L)',
    'cover', '72000000-0000-4000-8000-00000000000a', 'admin', duty, subject));
$$;
create function pg_temp.live_cover(duty text) returns uuid
language sql as $$
  select id from public.requests where assignment_id = duty::uuid and status in ('open', 'offered')
$$;

select pg_temp.ask_cover('53000000-0000-4000-8000-000000000001', 'Doctor about my condition');
select is(
  (select subject from public.requests where id = pg_temp.live_cover('53000000-0000-4000-8000-000000000001')),
  'Cover for Reception, Monday 6 April, 10am to 11am',
  'A cover request always names its duty in the database''s words, never text she typed'
);
select throws_ok(
  $$ select pg_temp.ask_cover('53000000-0000-4000-8000-000000000001') $$,
  '23505', null, 'There is only one live cover request per duty'
);
select throws_ok(
  $$ select pg_temp.ask_cover('53000000-0000-4000-8000-000000000004') $$,
  null, 'Only a published duty from today on can be covered', 'A draft duty cannot be covered'
);
select throws_ok(
  $$ select pg_temp.ask_cover('53000000-0000-4000-8000-000000000005') $$,
  null, 'Only a published duty from today on can be covered', 'A past duty cannot be covered'
);
select throws_ok(
  format($$ select pg_temp.as_account('72000000-0000-4000-8000-00000000000e',
    'update public.requests set status = ''claimed'', owner = ''72000000-0000-4000-8000-00000000000e'' where id = ''%s''') $$,
    pg_temp.live_cover('53000000-0000-4000-8000-000000000001')),
  null, 'A cover request is confirmed or declined, never claimed', 'Staff cannot claim a cover request'
);
select throws_ok(
  format($$ select pg_temp.as_account('72000000-0000-4000-8000-00000000000e',
    'update public.requests set route_to = ''housekeeping'' where id = ''%s''') $$,
    pg_temp.live_cover('53000000-0000-4000-8000-000000000001')),
  null, 'A cover request stays with whoever writes that roster', 'A cover request cannot move to another inbox'
);

-- Withdraw and ask again: the house is not told twice.
select pg_temp.as_account('72000000-0000-4000-8000-00000000000a', format(
  'update public.requests set status = ''withdrawn'' where id = %L', pg_temp.live_cover('53000000-0000-4000-8000-000000000001')));
select pg_temp.ask_cover('53000000-0000-4000-8000-000000000001');
select is(
  (select count(*) from public.notifications where account_id = '72000000-0000-4000-8000-00000000000b'
     and kind = 'cover_requested' and body like 'Reception, Monday 6 April%'),
  1::bigint,
  'Asking again for the same duty does not tell the house again'
);

select pg_temp.as_account('72000000-0000-4000-8000-00000000000b', format(
  'select public.offer_cover(%L)', pg_temp.live_cover('53000000-0000-4000-8000-000000000001')));
select lives_ok(
  format($$ select pg_temp.as_account('72000000-0000-4000-8000-00000000000a',
    'update public.requests set status = ''withdrawn'' where id = ''%s''') $$,
    pg_temp.live_cover('53000000-0000-4000-8000-000000000001')),
  'The asker can still withdraw after someone has offered'
);

-- The office gives the duty to someone else: the open cover closes and cannot be confirmed.
select pg_temp.ask_cover('53000000-0000-4000-8000-000000000001');
create temp table kept as select pg_temp.live_cover('53000000-0000-4000-8000-000000000001') as id;
select pg_temp.as_account('72000000-0000-4000-8000-00000000000b', format(
  'select public.offer_cover(%L)', (select id from kept)));
select pg_temp.as_account('72000000-0000-4000-8000-00000000000e', $$
  update public.assignments set person_id = '62000000-0000-4000-8000-00000000000c'
  where id = '53000000-0000-4000-8000-000000000001' $$);
select is(
  (select status::text from public.requests where id = (select id from kept)), 'withdrawn',
  'When the office gives a duty to someone else, its cover request closes'
);
select throws_ok(
  format($$ select pg_temp.as_account('72000000-0000-4000-8000-00000000000e', 'select public.confirm_cover(''%s'')') $$,
    (select id from kept)),
  null, 'Nobody has offered to cover yet',
  'A closed cover can never move the duty from the person who has it now'
);

-- Kitchen shifts: only housekeeping confirms.
select pg_temp.ask_cover('53000000-0000-4000-8000-000000000003');
select pg_temp.as_account('72000000-0000-4000-8000-00000000000b', format(
  'select public.offer_cover(%L)', pg_temp.live_cover('53000000-0000-4000-8000-000000000003')));
select throws_ok(
  format($$ select pg_temp.as_account('72000000-0000-4000-8000-00000000000e', 'select public.confirm_cover(''%s'')') $$,
    pg_temp.live_cover('53000000-0000-4000-8000-000000000003')),
  '42501', 'Only whoever writes that roster can confirm cover',
  'The office cannot confirm cover for a kitchen shift'
);
select pg_temp.as_account('72000000-0000-4000-8000-00000000000f', format(
  'select public.confirm_cover(%L)', pg_temp.live_cover('53000000-0000-4000-8000-000000000003')));
select is(
  (select person_id from public.assignments where id = '53000000-0000-4000-8000-000000000003'),
  '62000000-0000-4000-8000-00000000000b'::uuid,
  'When housekeeping confirms, the kitchen shift moves to the resident who offered'
);

-- Drafts tell nobody.
create temp table before_draft as select count(*) as n from public.notifications
  where account_id = '72000000-0000-4000-8000-00000000000c';
select pg_temp.as_account('72000000-0000-4000-8000-00000000000e', $$
  insert into public.assignments (id, duty_type_id, person_id, on_date)
  select '53000000-0000-4000-8000-000000000006', id, '62000000-0000-4000-8000-00000000000c', '2099-04-10'
  from public.duty_types where key = 'reception' $$);
select is(
  (select count(*) from public.notifications where account_id = '72000000-0000-4000-8000-00000000000c'),
  (select n from before_draft),
  'A draft duty tells nobody'
);

-- The office moves a published duty straight to the resident who offered: both are told.
update public.assignments set published_at = now() where id = '53000000-0000-4000-8000-000000000006';
select pg_temp.as_account('72000000-0000-4000-8000-00000000000c', $$
  insert into public.requests (kind, created_by, route_to, assignment_id, subject)
  values ('cover', '72000000-0000-4000-8000-00000000000c', 'admin', '53000000-0000-4000-8000-000000000006', '') $$);
select pg_temp.as_account('72000000-0000-4000-8000-00000000000a', format(
  'select public.offer_cover(%L)', pg_temp.live_cover('53000000-0000-4000-8000-000000000006')));
select pg_temp.as_account('72000000-0000-4000-8000-00000000000e', $$
  update public.assignments set person_id = '62000000-0000-4000-8000-00000000000a'
  where id = '53000000-0000-4000-8000-000000000006' $$);
select is(
  (select count(*) from public.notifications where kind = 'roster_changed'
     and (account_id, title) in (('72000000-0000-4000-8000-00000000000a'::uuid, 'You have a new duty'),
                                 ('72000000-0000-4000-8000-00000000000c'::uuid, 'A duty is no longer yours'))
     and body like '%10 April%'),
  2::bigint,
  'When the office moves a duty by hand, even to the resident who offered, both are told'
);

-- An offer is for the duty as it was: changing its time closes the cover, and she is told.
select pg_temp.ask_cover('53000000-0000-4000-8000-000000000006');
select pg_temp.as_account('72000000-0000-4000-8000-00000000000c', format(
  'select public.offer_cover(%L)', pg_temp.live_cover('53000000-0000-4000-8000-000000000006')));
create temp table moved as select pg_temp.live_cover('53000000-0000-4000-8000-000000000006') as id;
select pg_temp.as_account('72000000-0000-4000-8000-00000000000e', $$
  update public.assignments set starts_at = '17:00', ends_at = '18:00'
  where id = '53000000-0000-4000-8000-000000000006' $$);
select is(
  (select status::text from public.requests where id = (select id from moved)), 'withdrawn',
  'Changing a duty''s day or time closes its cover request'
);
select results_eq(
  $$ select title from public.notifications where account_id = '72000000-0000-4000-8000-00000000000c'
     and kind = 'cover_confirmed' and title = 'Cover no longer needed' $$,
  $$ values ('Cover no longer needed') $$,
  'The resident who offered is told when her offer ends without a confirmation'
);

-- Moving a duty into the past counts as removing it.
select pg_temp.as_account('72000000-0000-4000-8000-00000000000e', $$
  update public.assignments set on_date = '2000-02-01' where id = '53000000-0000-4000-8000-000000000006' $$);
select is(
  (select count(*) from public.notifications where account_id = '72000000-0000-4000-8000-00000000000a'
     and kind = 'roster_changed' and title || ' / ' || body = 'A duty was removed / Reception, Friday 10 April.'),
  1::bigint,
  'Moving a duty into the past tells her it was removed'
);

-- Staff never get reply notices: the office files a request and housekeeping closes it.
select pg_temp.as_account('72000000-0000-4000-8000-00000000000e', $$
  insert into public.requests (id, kind, created_by, route_to, subject)
  values ('62100000-0000-4000-8000-000000000009', 'message', '72000000-0000-4000-8000-00000000000e',
          'housekeeping', 'Test') $$);
select pg_temp.as_account('72000000-0000-4000-8000-00000000000f', $$
  update public.requests set status = 'done', closed_at = now() where id = '62100000-0000-4000-8000-000000000009' $$);
select is_empty(
  $$ select 1 from public.notifications where kind = 'request_reply'
     and account_id in ('72000000-0000-4000-8000-00000000000e', '72000000-0000-4000-8000-00000000000f') $$,
  'Staff never get reply notices, even on a request one of them filed'
);

-- The resident who offered leaves: the request goes back to the house.
select pg_temp.ask_cover('53000000-0000-4000-8000-000000000002');
select pg_temp.as_account('72000000-0000-4000-8000-00000000000b', format(
  'select public.offer_cover(%L)', pg_temp.live_cover('53000000-0000-4000-8000-000000000002')));
update public.people set active = false, deactivated_at = now() where id = '62000000-0000-4000-8000-00000000000b';
select results_eq(
  $$ select status::text, covered_by_person_id from public.requests
     where id = pg_temp.live_cover('53000000-0000-4000-8000-000000000002') $$,
  $$ values ('open', null::uuid) $$,
  'When the resident who offered leaves, the request is open to the house again'
);

select * from finish();
rollback;
