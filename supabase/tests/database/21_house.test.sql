-- M4 block A: the cake, notices telling the house, diary reminders. All rows are invented.
begin;
create extension if not exists pgtap with schema extensions;
select plan(27);

insert into auth.users (id) values
  ('74000000-0000-4000-8000-00000000000a'), ('74000000-0000-4000-8000-00000000000b'),
  ('74000000-0000-4000-8000-00000000000c'), ('74000000-0000-4000-8000-00000000000d'),
  ('74000000-0000-4000-8000-00000000000e'), ('74000000-0000-4000-8000-00000000000f');

-- A takes cakes; B and F share 29 February; C has no birthday on file; D has left; E the office.
insert into public.people (id, full_name, active, deactivated_at, birthday_day, birthday_month) values
  ('64000000-0000-4000-8000-00000000000a', 'Test Resident A', true, null, 3, 5),
  ('64000000-0000-4000-8000-00000000000b', 'Test Resident B', true, null, 29, 2),
  ('64000000-0000-4000-8000-00000000000c', 'Test Resident C', true, null, null, null),
  ('64000000-0000-4000-8000-00000000000d', 'Test Left', false, now(), 1, 1),
  ('64000000-0000-4000-8000-00000000000e', 'Olive Office', true, null, 8, 8),
  ('64000000-0000-4000-8000-00000000000f', 'Test Resident F', true, null, 29, 2);
insert into public.accounts (id, kind, person_id) values
  ('74000000-0000-4000-8000-00000000000a', 'resident', '64000000-0000-4000-8000-00000000000a'),
  ('74000000-0000-4000-8000-00000000000b', 'resident', '64000000-0000-4000-8000-00000000000b'),
  ('74000000-0000-4000-8000-00000000000c', 'resident', '64000000-0000-4000-8000-00000000000c'),
  ('74000000-0000-4000-8000-00000000000d', 'resident', '64000000-0000-4000-8000-00000000000d'),
  ('74000000-0000-4000-8000-00000000000e', 'admin', '64000000-0000-4000-8000-00000000000e'),
  ('74000000-0000-4000-8000-00000000000f', 'resident', '64000000-0000-4000-8000-00000000000f');

create function pg_temp.as_account(account text, stmt text) returns text
language plpgsql as $$
declare out text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', account, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  if stmt ~* '^\s*select' then
    execute stmt into out;
  else
    execute stmt;
  end if;
  execute 'reset role';
  return coalesce(nullif(out, ''), 'done');
exception when others then
  execute 'reset role';
  return 'error: ' || sqlerrm;
end;
$$;

create function pg_temp.cake_of(person text) returns uuid
language sql as $$
  select a.id from public.assignments a join public.duty_types d on d.id = a.duty_type_id
  where d.key = 'cake' and a.about_person_id = person::uuid
$$;

-- ---- the cake ---------------------------------------------------------------------

select is(private.next_birthday('64000000-0000-4000-8000-00000000000b', '2027-01-01'), '2027-02-28'::date,
  'A 29 February birthday falls on 28 February in a year without it');
select is(private.next_birthday('64000000-0000-4000-8000-00000000000b', '2028-01-01'), '2028-02-29'::date,
  'and on 29 February in a leap year');

select is(
  pg_temp.as_account('74000000-0000-4000-8000-00000000000a', $$select public.take_cake('64000000-0000-4000-8000-00000000000b')::text$$) ~ '^[0-9a-f-]{36}$',
  true, 'A resident takes the cake for someone''s next birthday'
);
select results_eq(
  $$ select a.person_id, a.on_date = private.next_birthday('64000000-0000-4000-8000-00000000000b'), a.published_at is not null
     from public.assignments a where a.id = pg_temp.cake_of('64000000-0000-4000-8000-00000000000b') $$,
  $$ values ('64000000-0000-4000-8000-00000000000a'::uuid, true, true) $$,
  'The cake is hers, on the birthday, and on the roster at once'
);
select is_empty(
  $$ select 1 from public.notifications where account_id = '74000000-0000-4000-8000-00000000000a' $$,
  'Taking a cake herself tells her nothing'
);
select is(
  pg_temp.as_account('74000000-0000-4000-8000-00000000000a', $$select public.take_cake('64000000-0000-4000-8000-00000000000f')::text$$) ~ '^[0-9a-f-]{36}$',
  true, 'Two residents can share a birthday, and one person can do both cakes'
);
select is(
  pg_temp.as_account('74000000-0000-4000-8000-00000000000c', $$select public.take_cake('64000000-0000-4000-8000-00000000000b')::text$$),
  'error: Someone already has that cake', 'One person per cake'
);
select is(
  pg_temp.as_account('74000000-0000-4000-8000-00000000000a', $$select public.take_cake('64000000-0000-4000-8000-00000000000a')::text$$),
  'error: Someone else does your cake', 'Nobody takes her own cake'
);
select is(
  pg_temp.as_account('74000000-0000-4000-8000-00000000000a', $$select public.take_cake('64000000-0000-4000-8000-00000000000c')::text$$),
  'error: Her birthday is not on file', 'No birthday on file, no cake'
);
select is(
  pg_temp.as_account('74000000-0000-4000-8000-00000000000a', $$select public.take_cake('64000000-0000-4000-8000-00000000000d')::text$$),
  'error: She is no longer in the house', 'No cake for someone who has left'
);
select is(
  pg_temp.as_account('74000000-0000-4000-8000-00000000000a', $$select public.take_cake('64000000-0000-4000-8000-00000000000e')::text$$),
  'error: Cakes are for residents', 'Cakes are for residents, not staff'
);
select is(
  pg_temp.as_account('74000000-0000-4000-8000-00000000000e', $$select public.take_cake('64000000-0000-4000-8000-00000000000a')::text$$),
  'error: Only a resident can take a cake', 'Staff put people on the cake from the roster instead'
);
select is(
  pg_temp.as_account('74000000-0000-4000-8000-00000000000c', format('select public.give_up_cake(%L)', pg_temp.cake_of('64000000-0000-4000-8000-00000000000b'))),
  'error: That is not a cake you can give up', 'Nobody gives up someone else''s cake'
);
select is(
  pg_temp.as_account('74000000-0000-4000-8000-00000000000a', format('select public.give_up_cake(%L)', pg_temp.cake_of('64000000-0000-4000-8000-00000000000b'))),
  'done', 'She can give up a cake she took'
);
select ok(
  pg_temp.cake_of('64000000-0000-4000-8000-00000000000b') is null
  and pg_temp.as_account('74000000-0000-4000-8000-00000000000c', $$select public.take_cake('64000000-0000-4000-8000-00000000000b')::text$$) ~ '^[0-9a-f-]{36}$',
  'and then it is free for someone else'
);

-- The office puts C on A's cake the day before A's birthday.
insert into public.assignments (duty_type_id, person_id, on_date, about_person_id, published_at, created_by)
select id, '64000000-0000-4000-8000-00000000000c', private.next_birthday('64000000-0000-4000-8000-00000000000a') - 1,
       '64000000-0000-4000-8000-00000000000a', now(), '74000000-0000-4000-8000-00000000000e'
from public.duty_types where key = 'cake';
select is(
  pg_temp.as_account('74000000-0000-4000-8000-00000000000f', $$select public.take_cake('64000000-0000-4000-8000-00000000000a')::text$$),
  'error: Someone already has that cake', 'A cake the office arranged on another day still counts: one person per cake'
);
select is(
  pg_temp.as_account('74000000-0000-4000-8000-00000000000c', format('select public.give_up_cake(%L)', pg_temp.cake_of('64000000-0000-4000-8000-00000000000a'))),
  'error: That is not a cake you can give up', 'A cake the office gave her goes through cover, not give up'
);

-- ---- notices ----------------------------------------------------------------------

insert into public.notification_prefs (account_id, kind, enabled) values
  ('74000000-0000-4000-8000-00000000000c', 'notice', false);
select pg_temp.as_account('74000000-0000-4000-8000-00000000000e', $$
  insert into public.notices (id, title, body, important, published_at, expires_at, created_by) values
    ('94000000-0000-4000-8000-000000000001', 'Hot water off on Thursday', '', true, now() + interval '2 days', now() + interval '3 days', '74000000-0000-4000-8000-00000000000e'),
    ('94000000-0000-4000-8000-000000000002', 'Formal dinner seating is up', '', false, now(), now() + interval '3 days', '74000000-0000-4000-8000-00000000000e') $$);

select results_eq(
  $$ select kind::text, title from public.notifications where account_id = '74000000-0000-4000-8000-00000000000a'
     and kind in ('notice', 'important_notice') order by kind $$,
  $$ values ('important_notice', 'Hot water off on Thursday'), ('notice', 'Formal dinner seating is up') $$,
  'A posted notice tells the house at once, even if a future time was sent: there is no scheduling'
);
select results_eq(
  $$ select kind::text from public.notifications where account_id = '74000000-0000-4000-8000-00000000000c'
     and kind in ('notice', 'important_notice') $$,
  $$ values ('important_notice') $$,
  'Ordinary notices can be switched off; important ones cannot'
);
select is_empty(
  $$ select 1 from public.notifications where kind in ('notice', 'important_notice') and account_id in
       ('74000000-0000-4000-8000-00000000000e', '74000000-0000-4000-8000-00000000000d') $$,
  'Not the author, not someone who has left'
);
select alike(
  (select body from public.notifications where account_id = '74000000-0000-4000-8000-00000000000a' and kind = 'notice'),
  'Posted by Olive. Up until %', 'It says who posted it and until when it is up'
);
select set_config('request.jwt.claims', '', true);
insert into public.notices (title, body, important, published_at, expires_at)
values ('Long gone', '', true, now() - interval '3 days', now() - interval '1 day');
select is_empty(
  $$ select 1 from public.notifications where title = 'Long gone' $$,
  'A notice already down tells nobody'
);
select pg_temp.as_account('74000000-0000-4000-8000-00000000000e',
  $$delete from public.notices where id = '94000000-0000-4000-8000-000000000002'$$);
select is_empty(
  $$ select 1 from public.notifications where title = 'Formal dinner seating is up' $$,
  'A deleted notice leaves nothing in anyone''s notifications'
);

-- ---- diary reminder ------------------------------------------------------------------

-- 7am in Sydney is the evening before in UTC, so the college clock must decide the day.
insert into public.events (id, title, location, starts_at, rsvp_required, created_by) values
  ('84000000-0000-4000-8000-000000000001', 'Retreat bus', 'Front door',
   ('2099-04-02 07:00'::timestamp at time zone 'Australia/Sydney'), true, '74000000-0000-4000-8000-00000000000e');
insert into public.rsvps (event_id, person_id, response) values
  ('84000000-0000-4000-8000-000000000001', '64000000-0000-4000-8000-00000000000a', 'yes'),
  ('84000000-0000-4000-8000-000000000001', '64000000-0000-4000-8000-00000000000b', 'no');
select is(private.queue_diary_reminders(('2099-04-01 17:50'::timestamp at time zone 'Australia/Sydney')), 0,
  'Before the reminder time, nobody is reminded');
select private.queue_diary_reminders(('2099-04-01 18:10'::timestamp at time zone 'Australia/Sydney'));
select results_eq(
  $$ select account_id::text, title || ' / ' || body from public.notifications where kind = 'diary_reminder' $$,
  $$ values ('74000000-0000-4000-8000-00000000000a', 'Retreat bus tomorrow / At 7am, Front door.') $$,
  'The evening before, by the college clock, only those who said yes are reminded'
);
select is(private.queue_diary_reminders(('2099-04-01 21:00'::timestamp at time zone 'Australia/Sydney')), 0,
  'Once per evening');
update public.events set starts_at = ('2099-04-03 07:00'::timestamp at time zone 'Australia/Sydney')
where id = '84000000-0000-4000-8000-000000000001';
select is(private.queue_diary_reminders(('2099-04-02 18:10'::timestamp at time zone 'Australia/Sydney')), 1,
  'An event moved to another day is reminded again for its new day');

select * from finish();
rollback;
