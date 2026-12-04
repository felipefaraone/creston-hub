-- M4 block A: the cake, notices telling the house, diary reminders. All rows are invented.
begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

insert into auth.users (id) values
  ('74000000-0000-4000-8000-00000000000a'), ('74000000-0000-4000-8000-00000000000b'),
  ('74000000-0000-4000-8000-00000000000c'), ('74000000-0000-4000-8000-00000000000d'),
  ('74000000-0000-4000-8000-00000000000e');

-- A takes cakes; B's birthday is 29 February; C has no birthday on file; D has left; E the office.
insert into public.people (id, full_name, active, deactivated_at, birthday_day, birthday_month) values
  ('64000000-0000-4000-8000-00000000000a', 'Test Resident A', true, null, 3, 5),
  ('64000000-0000-4000-8000-00000000000b', 'Test Resident B', true, null, 29, 2),
  ('64000000-0000-4000-8000-00000000000c', 'Test Resident C', true, null, null, null),
  ('64000000-0000-4000-8000-00000000000d', 'Test Left', false, now(), 1, 1),
  ('64000000-0000-4000-8000-00000000000e', 'Olive Office', true, null, null, null);
insert into public.accounts (id, kind, person_id) values
  ('74000000-0000-4000-8000-00000000000a', 'resident', '64000000-0000-4000-8000-00000000000a'),
  ('74000000-0000-4000-8000-00000000000b', 'resident', '64000000-0000-4000-8000-00000000000b'),
  ('74000000-0000-4000-8000-00000000000c', 'resident', '64000000-0000-4000-8000-00000000000c'),
  ('74000000-0000-4000-8000-00000000000d', 'resident', '64000000-0000-4000-8000-00000000000d'),
  ('74000000-0000-4000-8000-00000000000e', 'admin', '64000000-0000-4000-8000-00000000000e');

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
  return coalesce(nullif(out, ''), 'ok');
exception when others then
  execute 'reset role';
  return 'error: ' || sqlerrm;
end;
$$;

-- ---- the cake ---------------------------------------------------------------------

select is(
  pg_temp.as_account('74000000-0000-4000-8000-00000000000a', $$select public.take_cake('64000000-0000-4000-8000-00000000000b')::text$$) ~ '^[0-9a-f-]{36}$',
  true, 'A resident takes the cake for someone''s next birthday'
);
select results_eq(
  $$ select a.person_id, a.about_person_id, extract(month from a.on_date)::int, a.published_at is not null
     from public.assignments a join public.duty_types d on d.id = a.duty_type_id where d.key = 'cake' $$,
  $$ values ('64000000-0000-4000-8000-00000000000a'::uuid, '64000000-0000-4000-8000-00000000000b'::uuid, 2, true) $$,
  'The cake is hers, about the birthday girl, on her birthday, and on the roster at once'
);
select ok(
  (select extract(day from on_date)::int from public.assignments where about_person_id = '64000000-0000-4000-8000-00000000000b')
    in (28, 29),
  'A 29 February birthday falls on 28 February in a year without it'
);
select is_empty(
  $$ select 1 from public.notifications where account_id = '74000000-0000-4000-8000-00000000000a' $$,
  'Taking a cake herself tells her nothing'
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
  pg_temp.as_account('74000000-0000-4000-8000-00000000000e', $$select public.take_cake('64000000-0000-4000-8000-00000000000a')::text$$),
  'error: Only a resident can take a cake', 'Staff put people on the cake from the roster instead'
);
select is(
  pg_temp.as_account('74000000-0000-4000-8000-00000000000c', format('select public.give_up_cake(%L)',
    (select id from public.assignments where about_person_id = '64000000-0000-4000-8000-00000000000b'))),
  'error: That is not your cake', 'Nobody gives up someone else''s cake'
);
select is(
  pg_temp.as_account('74000000-0000-4000-8000-00000000000a', format('select public.give_up_cake(%L)',
    (select id from public.assignments where about_person_id = '64000000-0000-4000-8000-00000000000b'))),
  'ok', 'She can give up her own cake, and it is free for someone else'
);

-- ---- notices ----------------------------------------------------------------------

insert into public.notification_prefs (account_id, kind, enabled) values
  ('74000000-0000-4000-8000-00000000000c', 'notice', false);
select pg_temp.as_account('74000000-0000-4000-8000-00000000000e', $$
  insert into public.notices (title, body, important, expires_at, created_by) values
    ('Hot water off on Thursday', '', true, now() + interval '3 days', '74000000-0000-4000-8000-00000000000e'),
    ('Formal dinner seating is up', '', false, now() + interval '3 days', '74000000-0000-4000-8000-00000000000e') $$);

select results_eq(
  $$ select kind::text, title from public.notifications where account_id = '74000000-0000-4000-8000-00000000000a'
     order by kind $$,
  $$ values ('important_notice', 'Hot water off on Thursday'), ('notice', 'Formal dinner seating is up') $$,
  'A published notice tells the house, important or not'
);
select results_eq(
  $$ select kind::text from public.notifications where account_id = '74000000-0000-4000-8000-00000000000c' $$,
  $$ values ('important_notice') $$,
  'Ordinary notices can be switched off; important ones cannot'
);
select is_empty(
  $$ select 1 from public.notifications where account_id in
       ('74000000-0000-4000-8000-00000000000e', '74000000-0000-4000-8000-00000000000d') $$,
  'Not the author, not someone who has left'
);
select alike(
  (select body from public.notifications where account_id = '74000000-0000-4000-8000-00000000000a' and kind = 'notice'),
  'Posted by Olive. Comes down %', 'It says who posted it and when it comes down'
);

-- ---- diary reminder ------------------------------------------------------------------

insert into public.events (id, title, location, starts_at, rsvp_required, created_by) values
  ('84000000-0000-4000-8000-000000000001', 'Formal dinner', 'Dining room',
   ('2099-04-02 19:00'::timestamp at time zone 'Australia/Sydney'), true, '74000000-0000-4000-8000-00000000000e');
insert into public.rsvps (event_id, person_id, response) values
  ('84000000-0000-4000-8000-000000000001', '64000000-0000-4000-8000-00000000000a', 'yes'),
  ('84000000-0000-4000-8000-000000000001', '64000000-0000-4000-8000-00000000000b', 'no');
select private.queue_diary_reminders(('2099-04-01 18:10'::timestamp at time zone 'Australia/Sydney'));
select results_eq(
  $$ select account_id::text, title || ' / ' || body from public.notifications where kind = 'diary_reminder' $$,
  $$ values ('74000000-0000-4000-8000-00000000000a', 'Formal dinner tomorrow / At 7:00pm, Dining room.') $$,
  'The evening before, only those who said yes are reminded'
);

select * from finish();
rollback;
