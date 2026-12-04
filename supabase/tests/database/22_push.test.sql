-- M5: push delivery batches. All rows are invented.
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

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
  ('85000000-0000-4000-8000-000000000001', '75000000-0000-4000-8000-00000000000a', 'https://push.example.test/a1', 'k', 'a'),
  ('85000000-0000-4000-8000-000000000002', '75000000-0000-4000-8000-00000000000a', 'https://push.example.test/a2', 'k', 'a'),
  ('85000000-0000-4000-8000-000000000004', '75000000-0000-4000-8000-00000000000d', 'https://push.example.test/d1', 'k', 'a');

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
select throws_ok(
  $$ update public.settings set value = '"BN3Xyz"' where key = 'push.vapid_public_key' $$,
  null, null, 'Nobody can change the push key from the app, not even the office'
);
select set_config('request.jwt.claims', '', true);
select throws_ok(
  $$ update public.settings set value = '"not a key"' where key = 'push.vapid_public_key' $$,
  '23514', 'The push key must be a Web Push public key, or empty', 'The push key must look like a Web Push key'
);

select * from finish();
rollback;
