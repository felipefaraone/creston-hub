-- Rule tests: invitations and the two locks on sign in (step 4, decision L2).
-- Lock 1, private.before_user_created, runs inside Supabase Auth before a login is created.
-- Lock 2, private.link_new_user, gives a new Auth user a login row only from an open invitation.
begin;
create extension if not exists pgtap with schema extensions;
select plan(19);

-- @fixture

-- ---- inviting ------------------------------------------------------------------------------

select is(pg_temp.value_as('20000000-0000-4000-8000-000000000004',
  $$select public.invite_member('test.invitee@example.test', 'Test Invitee', 'resident')$$,
  $$select count(*)::text from public.person_details d join public.people p on p.id = d.person_id where d.email = 'test.invitee@example.test' and p.full_name = 'Test Invitee'$$),
  '1', 'The office invites a resident, which adds her to the directory with her email');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000005', null,
  $$select public.invite_member('test.invitee@example.test', 'Test Invitee', 'resident')::text$$),
  'error: Only the office can invite', 'Housekeeping cannot invite anyone');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000001', null,
  $$select public.invite_member('test.invitee@example.test', 'Test Invitee', 'admin')::text$$),
  'error: Only the office can invite', 'A resident cannot invite anyone, least of all an admin');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000004',
  $$select public.invite_member('Test.Mixed@Example.TEST', 'Test Mixed', 'resident')$$,
  $$select email from public.invitations where email like 'test.mixed%'$$),
  'test.mixed@example.test', 'An invited email is stored in lower case, so capitals never block a sign in');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000004',
  $$select public.invite_member('test.twice@example.test', 'Test Twice', 'resident')$$,
  $$select public.invite_member('test.twice@example.test', 'Test Twice', 'resident')::text$$),
  'error: This email has already been invited', 'The same email cannot be invited twice');
insert into auth.users (id, email) values ('20000000-0000-4000-8000-000000000020', 'test.taken@example.test');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000004', null,
  $$select public.invite_member('test.taken@example.test', 'Test Taken', 'resident')::text$$),
  'error: This email already has a login', 'An email that already has a login cannot be invited');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000004', null,
  $$select public.invite_member('test.committee2@example.test', null, 'committee')::text$$),
  'error: There is already a committee login', 'There is only ever one committee login');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000004',
  $$delete from public.invitations where id = '84000000-0000-4000-8000-000000000001'$$),
  'allowed', 'The office can cancel an invitation not yet used');

-- ---- lock 1: before a login is created --------------------------------------------------------

select is(private.before_user_created('{"user": {"email": "test.stranger@example.test"}}') -> 'error' ->> 'message',
  'This email has not been invited to Creston Hub. Please ask the office.',
  'Someone not invited is refused before any login is created');
select is(private.before_user_created('{"user": {"email": "Test.New.Arrival@Example.test"}}'), '{}'::jsonb,
  'An invited person is let through, whatever capitals she types');
insert into public.invitations (email, kind, person_id)
  values ('test.left@example.test', 'resident', '10000000-0000-4000-8000-000000000003');
select is(private.before_user_created('{"user": {"email": "test.left@example.test"}}') -> 'error' ->> 'http_code', '403',
  'An invitation for someone who has since left no longer lets her in');
select ok(not has_function_privilege('authenticated', 'private.before_user_created(jsonb)', 'execute')
  and not has_function_privilege('anon', 'private.before_user_created(jsonb)', 'execute')
  and has_function_privilege('supabase_auth_admin', 'private.before_user_created(jsonb)', 'execute'),
  'Only Supabase Auth itself can run the invitation check');

-- ---- lock 2: the first sign in ------------------------------------------------------------------

insert into auth.users (id, email) values ('20000000-0000-4000-8000-000000000021', 'Test.New.Arrival@example.test');
select is((select kind::text || ' ' || person_id from public.accounts where id = '20000000-0000-4000-8000-000000000021'),
  'resident 10000000-0000-4000-8000-000000000007',
  'At her first sign in, her login is created from the invitation, as the right person and kind');
select ok((select accepted_at is not null from public.invitations where id = '84000000-0000-4000-8000-000000000001'),
  'The invitation is marked as used');
select is(private.before_user_created('{"user": {"email": "test.new.arrival@example.test"}}') -> 'error' ->> 'http_code', '403',
  'A used invitation cannot let a second login in');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000004',
  $$delete from public.invitations where id = '84000000-0000-4000-8000-000000000001'$$),
  'denied', 'A used invitation stays as the record of who invited whom');

insert into auth.users (id, email) values ('20000000-0000-4000-8000-000000000022', 'test.stranger@example.test');
select is(
  (select count(*) from public.accounts where id = '20000000-0000-4000-8000-000000000022')
  + pg_temp.count_as('20000000-0000-4000-8000-000000000022', 'select count(*) from public.people'),
  0::bigint,
  'Even if the first lock were switched off, someone not invited gets no login and reads nothing');

delete from public.accounts where id = '20000000-0000-4000-8000-000000000007';
insert into public.invitations (email, kind) values ('test.committee@example.test', 'committee');
insert into auth.users (id, email) values ('20000000-0000-4000-8000-000000000023', 'test.committee@example.test');
select is((select kind::text || ' ' || coalesce(person_id::text, 'no person') from public.accounts where id = '20000000-0000-4000-8000-000000000023'),
  'committee no person', 'The committee invitation creates the shared committee login, which belongs to no person');

insert into public.invitations (email, kind, person_id)
  values ('test.two.again@example.test', 'cook', '10000000-0000-4000-8000-000000000002');
update public.people set active = false, deactivated_at = now() where id = '10000000-0000-4000-8000-000000000002';
select is((select count(*) from public.invitations where email = 'test.two.again@example.test'), 0::bigint,
  'Deactivating a person withdraws any invitation she has not used');

select * from finish();
rollback;
