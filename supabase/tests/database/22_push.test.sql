-- M5: push delivery batches and photo cleanup. All rows are invented.
begin;
create extension if not exists pgtap with schema extensions;
select plan(22);
-- As on hosted Supabase, the signed in role can see the extensions schema (pgTAP lives there).
grant usage on schema extensions to authenticated;

insert into auth.users (id) values
  ('75000000-0000-4000-8000-00000000000a'), ('75000000-0000-4000-8000-00000000000b'),
  ('75000000-0000-4000-8000-00000000000d'), ('75000000-0000-4000-8000-00000000000e');
insert into public.people (id, full_name, active, deactivated_at) values
  ('65000000-0000-4000-8000-00000000000a', 'Test Resident A', true, null),
  ('65000000-0000-4000-8000-00000000000b', 'Test Resident B', true, null),
  ('65000000-0000-4000-8000-00000000000d', 'Test Left', false, now()),
  ('65000000-0000-4000-8000-00000000000e', 'Test Office', true, null);
insert into public.accounts (id, kind, person_id) values
  ('75000000-0000-4000-8000-00000000000a', 'resident', '65000000-0000-4000-8000-00000000000a'),
  ('75000000-0000-4000-8000-00000000000b', 'resident', '65000000-0000-4000-8000-00000000000b'),
  ('75000000-0000-4000-8000-00000000000d', 'resident', '65000000-0000-4000-8000-00000000000d'),
  ('75000000-0000-4000-8000-00000000000e', 'admin', '65000000-0000-4000-8000-00000000000e');

-- A has two phones, B none, D has left but kept a phone.
insert into public.push_subscriptions (id, account_id, endpoint, p256dh, auth_key) values
  ('85000000-0000-4000-8000-000000000001', '75000000-0000-4000-8000-00000000000a', 'https://fcm.googleapis.com/fcm/send/a1', 'k', 'a'),
  ('85000000-0000-4000-8000-000000000002', '75000000-0000-4000-8000-00000000000a', 'https://fcm.googleapis.com/fcm/send/a2', 'k', 'a'),
  ('85000000-0000-4000-8000-000000000004', '75000000-0000-4000-8000-00000000000d', 'https://fcm.googleapis.com/fcm/send/d1', 'k', 'a');

insert into public.notifications (id, account_id, kind, title, body, link_path, created_at) values
  ('95000000-0000-4000-8000-000000000001', '75000000-0000-4000-8000-00000000000a', 'roster_changed', 'Roster published', 'Your duties are on Today.', '/today', now()),
  ('95000000-0000-4000-8000-000000000002', '75000000-0000-4000-8000-00000000000b', 'roster_changed', 'Roster published', 'Your duties are on Today.', '/today', now()),
  ('95000000-0000-4000-8000-000000000003', '75000000-0000-4000-8000-00000000000d', 'roster_changed', 'Roster published', 'Your duties are on Today.', '/today', now()),
  ('95000000-0000-4000-8000-000000000004', '75000000-0000-4000-8000-00000000000a', 'meal_reminder', 'Old reminder', 'Too late now.', '/meals', now() - interval '2 hours');

create temp table batch as select * from private.claim_push_batch();

select results_eq(
  $$ select notification_id::text, subscription_id::text, title from batch order by subscription_id $$,
  $$ values ('95000000-0000-4000-8000-000000000001', '85000000-0000-4000-8000-000000000001', 'Roster published'),
            ('95000000-0000-4000-8000-000000000001', '85000000-0000-4000-8000-000000000002', 'Roster published') $$,
  'A new notification goes to every phone she has asked for it on'
);
select is_empty(
  $$ select 1 from batch where subscription_id = '85000000-0000-4000-8000-000000000004' $$,
  'Someone who has left is never pushed to, even with her phone still registered'
);
select is(
  (select pushed_at is not null from public.notifications where id = '95000000-0000-4000-8000-000000000002'), true,
  'A notification for someone with no phone registered is still claimed, so it is not tried again'
);
select is(
  (select pushed_at from public.notifications where id = '95000000-0000-4000-8000-000000000004'), null,
  'A notification older than an hour is never pushed: a late reminder is worse than none'
);
select is_empty(
  $$ select * from private.claim_push_batch() $$,
  'A claimed notification is never pushed twice'
);

select private.push_report(array['85000000-0000-4000-8000-000000000001']::uuid[], array['85000000-0000-4000-8000-000000000002']::uuid[]);
select results_eq(
  $$ select id::text, last_used_at is not null from public.push_subscriptions where account_id = '75000000-0000-4000-8000-00000000000a' $$,
  $$ values ('85000000-0000-4000-8000-000000000001', true) $$,
  'A phone that answered is marked used; a phone that is gone is removed'
);

select lives_ok($$ select private.ask_for_push() $$, 'Without the setup in Vault, the minute job does nothing and fails nothing');

select set_config('request.jwt.claims', json_build_object('sub', '75000000-0000-4000-8000-00000000000e', 'role', 'authenticated')::text, true);
set local role authenticated;
select throws_ok(
  $$ update public.settings set value = to_jsonb(repeat('C', 87)) where key = 'push.vapid_public_key' $$,
  '42501', null::text, 'Nobody can change the push key from the app, not even the office'
);
reset role;
select set_config('request.jwt.claims', '', true);
select throws_ok(
  $$ update public.settings set value = '"not a key"' where key = 'push.vapid_public_key' $$,
  '23514', 'The push key must be a Web Push public key, or empty', 'The push key must look like a Web Push key'
);

select lives_ok(
  $$ update public.settings set value = to_jsonb(repeat('B', 87)) where key = 'push.vapid_public_key' $$,
  'The setup workflow, as the database owner, can set a real key'
);

-- Photo cleanup (doc 05 §6). The stand in storage keeps rows only; the files go via the Storage API.
insert into storage.buckets (id, name, public) values ('request-photos', 'request-photos', false) on conflict do nothing;
insert into storage.objects (bucket_id, name, created_at) values
  ('request-photos', '75000000-0000-4000-8000-00000000000a/00000000-0000-4000-8000-000000000001.jpg', now() - interval '2 days'),
  ('request-photos', '75000000-0000-4000-8000-00000000000a/00000000-0000-4000-8000-000000000002.jpg', now() - interval '1 hour'),
  ('request-photos', '75000000-0000-4000-8000-00000000000a/00000000-0000-4000-8000-000000000003.jpg', now() - interval '5 months'),
  ('request-photos', '75000000-0000-4000-8000-00000000000a/00000000-0000-4000-8000-000000000004.jpg', now() - interval '5 months'),
  ('request-photos', '75000000-0000-4000-8000-00000000000a/00000000-0000-4000-8000-000000000005.jpg', now() - interval '13 months');
insert into public.requests (kind, status, created_by, route_to, subject, photo_path, created_at, closed_at) values
  ('broken', 'done', '75000000-0000-4000-8000-00000000000a', 'housekeeping', 'Test closed long ago',
   '75000000-0000-4000-8000-00000000000a/00000000-0000-4000-8000-000000000003.jpg', now() - interval '5 months', now() - interval '4 months'),
  ('broken', 'done', '75000000-0000-4000-8000-00000000000a', 'housekeeping', 'Test closed lately',
   '75000000-0000-4000-8000-00000000000a/00000000-0000-4000-8000-000000000004.jpg', now() - interval '5 months', now() - interval '1 month'),
  ('broken', 'open', '75000000-0000-4000-8000-00000000000a', 'housekeeping', 'Test open a long time',
   '75000000-0000-4000-8000-00000000000a/00000000-0000-4000-8000-000000000005.jpg', now() - interval '13 months', null);

select results_eq(
  $$ select right(name, 5) from private.photos_to_remove() order by name $$,
  $$ values ('1.jpg'), ('3.jpg'), ('5.jpg') $$,
  'Cleanup takes a photo on no request after a day, three months after its request closed, and anything past twelve months'
);
select is_empty(
  $$ select 1 from private.photos_to_remove() where name like '%2.jpg' $$,
  'A photo uploaded in the last day is left alone, so a send in progress is never touched'
);
select is_empty(
  $$ select 1 from private.photos_to_remove() where name like '%4.jpg' $$,
  'A photo on a request closed less than three months ago stays'
);
select private.photos_removed('request-photos', array['75000000-0000-4000-8000-00000000000a/00000000-0000-4000-8000-000000000003.jpg']);
select is(
  (select photo_path from public.requests where subject = 'Test closed long ago'), null,
  'Once the file is gone, the request forgets its photo'
);
select throws_ok(
  $$ select private.call_function('anything') $$,
  null, null, 'The job caller reaches only its two functions'
);

-- Lock screens never show typed text (doc 16, H5).
insert into public.notifications (id, account_id, kind, title, body, link_path) values
  ('95000000-0000-4000-8000-000000000010', '75000000-0000-4000-8000-00000000000a', 'notice', 'Room 12 flood', 'Posted by Test.', '/today'),
  ('95000000-0000-4000-8000-000000000011', '75000000-0000-4000-8000-00000000000a', 'diary_reminder', 'Dinner at Test Place', 'Room 3, 7pm', '/diary');
select results_eq(
  $$ select distinct title, body from private.claim_push_batch() order by title $$,
  $$ values ('Event tomorrow', 'Open your diary for the details.'), ('New notice', 'Open Creston Hub to read it.') $$,
  'A notice title or an event name never reaches a locked phone; the bell keeps the words'
);

-- A phone registered anywhere but a push service is never posted to.
insert into public.push_subscriptions (account_id, endpoint, p256dh, auth_key) values
  ('75000000-0000-4000-8000-00000000000b', 'https://attacker.example.test/x', 'k', 'a');
insert into public.notifications (account_id, kind, title, body, link_path) values
  ('75000000-0000-4000-8000-00000000000b', 'roster_changed', 'Roster published', 'Your duties are on Today.', '/today');
select is_empty(
  $$ select 1 from private.claim_push_batch() where endpoint like '%attacker%' $$,
  'The function only ever posts to real push services'
);

-- Turning push on, as a signed in resident (the browser's path).
select set_config('request.jwt.claims', json_build_object('sub', '75000000-0000-4000-8000-00000000000b', 'role', 'authenticated')::text, true);
set local role authenticated;
select lives_ok(
  $$ select public.register_my_device('https://fcm.googleapis.com/fcm/send/b1', repeat('P', 87), repeat('A', 22)) $$,
  'A resident turns push on for her phone'
);
select lives_ok(
  $$ select public.register_my_device('https://fcm.googleapis.com/fcm/send/a1', repeat('P', 87), repeat('A', 22)) $$,
  'A phone that last belonged to someone else becomes hers when she turns push on'
);
select throws_ok(
  $$ select public.register_my_device('https://attacker.example.test/y', repeat('P', 87), repeat('A', 22)) $$,
  '23514', null::text, 'A push address must be a real push service'
);
reset role;
select results_eq(
  $$ select account_id::text from public.push_subscriptions where endpoint = 'https://fcm.googleapis.com/fcm/send/a1' $$,
  $$ values ('75000000-0000-4000-8000-00000000000b') $$,
  'The earlier login on that phone no longer gets its notifications there'
);
select set_config('request.jwt.claims', json_build_object('sub', '75000000-0000-4000-8000-00000000000d', 'role', 'authenticated')::text, true);
set local role authenticated;
select throws_ok(
  $$ select public.register_my_device('https://fcm.googleapis.com/fcm/send/d2', repeat('P', 87), repeat('A', 22)) $$,
  '42501', null::text, 'Someone who has left cannot turn push on'
);
reset role;
select set_config('request.jwt.claims', '', true);

select * from finish();
rollback;
