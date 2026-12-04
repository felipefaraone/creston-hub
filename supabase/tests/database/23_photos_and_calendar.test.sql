-- M5 block B: profile photos with office approval, and the Google Calendar import.
-- All rows are invented.
begin;
create extension if not exists pgtap with schema extensions;
select plan(46);

insert into auth.users (id) values
  ('76000000-0000-4000-8000-00000000000a'), ('76000000-0000-4000-8000-00000000000b'),
  ('76000000-0000-4000-8000-00000000000c'), ('76000000-0000-4000-8000-00000000000d'),
  ('76000000-0000-4000-8000-00000000000e');

-- A and B residents, E the office, D has left, C the committee login (no person).
insert into public.people (id, full_name, active, deactivated_at) values
  ('66000000-0000-4000-8000-00000000000a', 'Test Resident A', true, null),
  ('66000000-0000-4000-8000-00000000000b', 'Test Resident B', true, null),
  ('66000000-0000-4000-8000-00000000000d', 'Test Left', false, now()),
  ('66000000-0000-4000-8000-00000000000e', 'Test Office', true, null);
insert into public.accounts (id, kind, person_id) values
  ('76000000-0000-4000-8000-00000000000a', 'resident', '66000000-0000-4000-8000-00000000000a'),
  ('76000000-0000-4000-8000-00000000000b', 'resident', '66000000-0000-4000-8000-00000000000b'),
  ('76000000-0000-4000-8000-00000000000c', 'committee', null),
  ('76000000-0000-4000-8000-00000000000d', 'resident', '66000000-0000-4000-8000-00000000000d'),
  ('76000000-0000-4000-8000-00000000000e', 'admin', '66000000-0000-4000-8000-00000000000e');

create function pg_temp.attempt(account text, stmt text) returns text
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', account, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  execute stmt;
  execute 'reset role';
  return 'allowed';
exception when others then
  execute 'reset role';
  return 'denied';
end;
$$;

create function pg_temp.seen(account text) returns bigint
language plpgsql as $$
declare n bigint;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', account, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from storage.objects where bucket_id = 'profile-photos';
  execute 'reset role';
  return n;
end;
$$;

create function pg_temp.status(account text) returns text
language plpgsql as $$
declare r text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', account, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select coalesce(string_agg(linked::text || ' ' || coalesce(pull_result, '-'), ','), 'nothing') into r
    from public.calendar_status();
  execute 'reset role';
  return r;
end;
$$;

\set a1 '66000000-0000-4000-8000-00000000000a/11111111-1111-4111-8111-111111111111.jpg'
\set a2 '66000000-0000-4000-8000-00000000000a/22222222-2222-4222-8222-222222222222.jpg'

-- ---- photos --------------------------------------------------------------------------------

select is((select public from storage.buckets where id = 'profile-photos'), false, 'The profile photo bucket is private');

select is(pg_temp.attempt('76000000-0000-4000-8000-00000000000a',
  format($$insert into storage.objects (bucket_id, name) values ('profile-photos', %L)$$, :'a1')),
  'allowed', 'A resident sends a photo into her own folder');
select is(pg_temp.attempt('76000000-0000-4000-8000-00000000000a',
  $$insert into storage.objects (bucket_id, name) values ('profile-photos', '66000000-0000-4000-8000-00000000000b/33333333-3333-4333-8333-333333333333.jpg')$$),
  'denied', 'Nobody sends a photo into someone else''s folder');
select is(pg_temp.attempt('76000000-0000-4000-8000-00000000000d',
  $$insert into storage.objects (bucket_id, name) values ('profile-photos', '66000000-0000-4000-8000-00000000000d/44444444-4444-4444-8444-444444444444.jpg')$$),
  'denied', 'Someone who has left cannot send a photo');
select is(pg_temp.attempt('76000000-0000-4000-8000-00000000000c',
  $$insert into storage.objects (bucket_id, name) values ('profile-photos', 'committee/55555555-5555-4555-8555-555555555555.jpg')$$),
  'denied', 'The committee login, with no person, has no photo');

select is(pg_temp.seen('76000000-0000-4000-8000-00000000000b'), 0::bigint,
  'A photo not yet approved is not seen by other residents');
select is(pg_temp.seen('76000000-0000-4000-8000-00000000000a'), 1::bigint, 'She sees her own photo while it waits');
select is(pg_temp.seen('76000000-0000-4000-8000-00000000000e'), 1::bigint, 'The office sees a photo waiting');

select is(pg_temp.attempt('76000000-0000-4000-8000-00000000000a',
  $$select public.submit_my_photo('66000000-0000-4000-8000-00000000000b/33333333-3333-4333-8333-333333333333.jpg')$$),
  'denied', 'She cannot ask for a photo from someone else''s folder');
select is(pg_temp.attempt('76000000-0000-4000-8000-00000000000a',
  $$select public.submit_my_photo('66000000-0000-4000-8000-00000000000a/99999999-9999-4999-8999-999999999999.jpg')$$),
  'denied', 'She cannot ask for a photo that was never sent');
select is(pg_temp.attempt('76000000-0000-4000-8000-00000000000a',
  format($$select public.submit_my_photo(%L)$$, :'a1')), 'allowed', 'She asks the office for her photo');

-- A second photo replaces the one waiting.
select pg_temp.attempt('76000000-0000-4000-8000-00000000000a',
  format($$insert into storage.objects (bucket_id, name) values ('profile-photos', %L)$$, :'a2'));
select is(pg_temp.attempt('76000000-0000-4000-8000-00000000000a',
  format($$select public.submit_my_photo(%L)$$, :'a2')), 'allowed', 'She can send another photo while one waits');
select is((select string_agg(storage_path, ',') from public.photo_queue
           where person_id = '66000000-0000-4000-8000-00000000000a' and status = 'pending'),
  :'a2', 'Only her latest photo waits');

select is(pg_temp.attempt('76000000-0000-4000-8000-00000000000a',
  $$insert into public.photo_queue (person_id, storage_path) values ('66000000-0000-4000-8000-00000000000a', '66000000-0000-4000-8000-00000000000a/x.jpg')$$),
  'denied', 'The queue changes only through the photo functions');
select is(pg_temp.attempt('76000000-0000-4000-8000-00000000000a',
  format($$select public.review_photo((select id from public.photo_queue where storage_path = %L), true)$$, :'a2')),
  'denied', 'A resident cannot approve her own photo');
select is(pg_temp.attempt('76000000-0000-4000-8000-00000000000e',
  format($$select public.review_photo((select id from public.photo_queue where storage_path = %L), true)$$, :'a2')),
  'allowed', 'The office approves it');
select is((select photo_path from public.people where id = '66000000-0000-4000-8000-00000000000a'), :'a2',
  'Approved, it is her photo');
select is(pg_temp.attempt('76000000-0000-4000-8000-00000000000e',
  format($$select public.review_photo((select id from public.photo_queue where storage_path = %L), false)$$, :'a2')),
  'denied', 'A photo already reviewed cannot be reviewed again');
select is(pg_temp.seen('76000000-0000-4000-8000-00000000000b'), 1::bigint,
  'Other residents see her approved photo, and not the one she replaced');
select is(pg_temp.seen('76000000-0000-4000-8000-00000000000d'), 0::bigint, 'Someone who has left sees no photos');

-- A refused photo stays hers alone.
select pg_temp.attempt('76000000-0000-4000-8000-00000000000b',
  $$insert into storage.objects (bucket_id, name) values ('profile-photos', '66000000-0000-4000-8000-00000000000b/66666666-6666-4666-8666-666666666666.jpg')$$);
select pg_temp.attempt('76000000-0000-4000-8000-00000000000b',
  $$select public.submit_my_photo('66000000-0000-4000-8000-00000000000b/66666666-6666-4666-8666-666666666666.jpg')$$);
select pg_temp.attempt('76000000-0000-4000-8000-00000000000e',
  $$select public.review_photo((select id from public.photo_queue where person_id = '66000000-0000-4000-8000-00000000000b'), false)$$);
select is((select photo_path from public.people where id = '66000000-0000-4000-8000-00000000000b'), null,
  'A refused photo does not go up');

select is(pg_temp.attempt('76000000-0000-4000-8000-00000000000a',
  $$update public.people set photo_path = null where id = '66000000-0000-4000-8000-00000000000a'$$),
  'denied', 'Her photo changes only through the photo functions');
select is(pg_temp.attempt('76000000-0000-4000-8000-00000000000a', $$select public.remove_my_photo()$$),
  'allowed', 'She takes her photo down herself, without asking');
select is((select photo_path from public.people where id = '66000000-0000-4000-8000-00000000000a'), null,
  'Taken down, nobody sees it');

-- Cleanup: files neither up nor waiting, after a day.
update storage.objects set created_at = now() - interval '2 days' where bucket_id = 'profile-photos';
select results_eq(
  $$ select right(name, 12) from private.photos_to_remove() where bucket = 'profile-photos' order by name $$,
  $$ values ('11111111.jpg'), ('22222222.jpg'), ('66666666.jpg') $$,
  'Cleanup takes replaced, refused and taken down photos'
);

-- A photo waiting when she leaves is withdrawn, and the office cannot approve it (fresh review B1).
select pg_temp.attempt('76000000-0000-4000-8000-00000000000b',
  $$insert into storage.objects (bucket_id, name) values ('profile-photos', '66000000-0000-4000-8000-00000000000b/77777777-7777-4777-8777-777777777777.jpg')$$);
select pg_temp.attempt('76000000-0000-4000-8000-00000000000b',
  $$select public.submit_my_photo('66000000-0000-4000-8000-00000000000b/77777777-7777-4777-8777-777777777777.jpg')$$);
select set_config('request.jwt.claims', '', true);
update public.people set active = false, deactivated_at = now() where id = '66000000-0000-4000-8000-00000000000b';
select is((select count(*) from public.photo_queue where person_id = '66000000-0000-4000-8000-00000000000b' and status = 'pending'),
  0::bigint, 'Leaving withdraws a photo still waiting');
update public.people set photo_path = '66000000-0000-4000-8000-00000000000b/77777777-7777-4777-8777-777777777777.jpg',
  deactivated_at = now() - interval '13 months' where id = '66000000-0000-4000-8000-00000000000b';
select ok(exists (select 1 from private.photos_to_remove() where name like '66000000-0000-4000-8000-00000000000b/%'),
  'Twelve months after she left, everything in her folder goes, her last photo included');
select throws_ok(
  $$ update public.people set photo_path = '66000000-0000-4000-8000-00000000000a/x.jpg' where id = '66000000-0000-4000-8000-00000000000b' $$,
  '23514', null::text, 'A photo is only ever one from her own folder'
);

-- ---- calendar ------------------------------------------------------------------------------

\set cal 'https://calendar.google.com/calendar/ical/test%40group.calendar.google.com/private-0123abcd/basic.ics'

select is(pg_temp.attempt('76000000-0000-4000-8000-00000000000a',
  format($$select public.set_calendar_address(%L)$$, :'cal')), 'denied', 'A resident cannot link a calendar');
select is(pg_temp.attempt('76000000-0000-4000-8000-00000000000c',
  $$select public.set_calendar_address('https://evil.example.test/cal.ics')$$),
  'denied', 'Only a Google Calendar address is taken, so the function never fetches anything else');
select is(pg_temp.attempt('76000000-0000-4000-8000-00000000000c',
  format($$select public.set_calendar_address(%L)$$, :'cal')), 'allowed', 'The committee links its calendar');
select is(pg_temp.status('76000000-0000-4000-8000-00000000000c'), 'true -', 'The committee sees it is linked');
select is(pg_temp.status('76000000-0000-4000-8000-00000000000a'), 'nothing', 'A resident learns nothing about it');
select is(pg_temp.attempt('76000000-0000-4000-8000-00000000000c', $$select * from private.calendar_feed$$),
  'denied', 'Nobody reads the calendar''s secret address from the app');

select private.calendar_import(
  jsonb_build_array(
    jsonb_build_object('uid', 'g1', 'title', 'Formal dinner', 'location', 'Test hall',
      'starts_at', now() + interval '3 days', 'ends_at', now() + interval '3 days 2 hours', 'all_day', false),
    jsonb_build_object('uid', 'g2', 'title', 'Retreat', 'starts_at', now() + interval '10 days', 'all_day', true)
  ), now() - interval '1 day', now() + interval '120 days');
select is((select count(*) from public.events where source = 'google'), 2::bigint, 'Imported events appear in the diary');
select is((select all_day from public.events where external_uid = 'g2'), true, 'An all day event stays all day');

insert into public.rsvps (event_id, person_id, response)
  select id, '66000000-0000-4000-8000-00000000000a', 'yes' from public.events where external_uid = 'g1';
select private.calendar_import(
  jsonb_build_array(
    jsonb_build_object('uid', 'g1', 'title', 'Formal dinner, moved', 'location', 'Test hall',
      'starts_at', now() + interval '4 days', 'all_day', false)
  ), now() - interval '1 day', now() + interval '120 days');
select is((select title from public.events where external_uid = 'g1'), 'Formal dinner, moved',
  'A changed event is updated, keeping who is going');
select is((select count(*) from public.rsvps r join public.events e on e.id = r.event_id where e.external_uid = 'g1'),
  1::bigint, 'Her answer survives the change');
select is((select count(*) from public.events where external_uid = 'g2'), 0::bigint,
  'An event cancelled in Google Calendar leaves the diary');
select is(pg_temp.attempt('76000000-0000-4000-8000-00000000000e',
  $$update public.events set title = 'Changed here' where external_uid = 'g1'$$) || ':' ||
  (select title from public.events where external_uid = 'g1'),
  'allowed:Formal dinner, moved', 'Imported events cannot be changed in the app');

-- An import that had to stop early removes nothing (fresh review B2).
select private.calendar_import('[]'::jsonb, now() - interval '1 day', now() + interval '120 days', false);
select is((select count(*) from public.events where external_uid = 'g1'), 1::bigint,
  'When the calendar could not be read in full, nothing leaves the diary');
select is((select pull_result from private.calendar_feed), '0 events, more not read',
  'The committee is told some of the calendar was not read');
-- An id too long to keep is skipped on both sides, never inserted then removed (B4).
select private.calendar_import(
  jsonb_build_array(
    jsonb_build_object('uid', 'g1', 'title', 'Formal dinner, moved', 'starts_at', now() + interval '4 days'),
    jsonb_build_object('uid', repeat('z', 301), 'title', 'Too long', 'starts_at', now() + interval '5 days')
  ), now() - interval '1 day', now() + interval '120 days');
select is((select count(*) from public.events where source = 'google'), 1::bigint,
  'An event with an id too long to keep is left out, and the import still runs');
select is((select count(*) from public.events where title = 'Too long'), 0::bigint, 'and nothing half saved');

select is(pg_temp.attempt('76000000-0000-4000-8000-00000000000e', $$select public.set_calendar_address(null)$$),
  'allowed', 'The office can unlink the calendar');
select is((select count(*) from public.events where source = 'google' and starts_at > now()), 0::bigint,
  'Unlinking takes the imported events still to come out of the diary');

select * from finish();
rollback;
