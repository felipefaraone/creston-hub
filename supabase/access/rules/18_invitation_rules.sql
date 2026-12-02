-- Rule tests: invitations and the two locks on sign in (step 4, decision L2, fresh review of
-- 2 December 2026).
-- Lock 1, private.before_user_created, runs inside Supabase Auth before a login is created.
-- Lock 2: a login row is created only once Supabase has confirmed the email, that is once she has
-- typed the code from her own inbox. A session signed in with a password counts as nobody.
begin;
create extension if not exists pgtap with schema extensions;
select plan(31);

-- @fixture

-- Like pg_temp.count_as, but the session says it was signed in with a password.
create function pg_temp.count_with_password(actor uuid, query text) returns bigint
language plpgsql
as $$
declare
  n bigint;
begin
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', actor, 'role', 'authenticated',
      'amr', json_build_array(json_build_object('method', 'password', 'timestamp', 1)))::text, true);
    execute 'set local role authenticated';
    execute query into n;
    raise exception using errcode = 'P0099', message = n::text;
  exception
    when sqlstate 'P0099' then return sqlerrm::bigint;
    when insufficient_privilege then return 0;
  end;
end;
$$;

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
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000004', null,
  $$select (public.invite_member('test.new.admin@example.test', 'Test New Admin', 'admin') is not null)::text$$),
  'true', 'The office can invite another admin, by design: two admins, and a successor at handover');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000004',
  $$select public.invite_member('Test.Mixed@Example.TEST', 'Test Mixed', 'resident')$$,
  $$select email from public.invitations where email like 'test.mixed%'$$),
  'test.mixed@example.test', 'An invited email is stored in lower case, so capitals never block a sign in');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000004',
  $$select public.invite_member('test.twice@example.test', 'Test Twice', 'resident')$$,
  $$select public.invite_member('test.twice@example.test', 'Test Twice', 'resident')::text$$),
  'error: This email has already been invited', 'The same email cannot be invited twice');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000004', null,
  $$select public.invite_member('test.committee2@example.test', null, 'committee')::text$$),
  'error: There is already a committee login', 'There is only ever one committee login');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000004', null,
  $$select public.invite_member('test.resident.one@example.test', null, 'resident', '10000000-0000-4000-8000-000000000001')::text$$),
  'error: This person already has a login. If she has left and is returning, reactivate her instead',
  'Someone who already has a login is not invited again; the office reactivates her instead');

insert into public.people (id, full_name) values ('10000000-0000-4000-8000-000000000008', 'Test Already Listed');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000004',
  $$select public.invite_member('test.listed@example.test', null, 'resident', '10000000-0000-4000-8000-000000000008')$$,
  $$select count(*)::text || ' ' || (select email from public.person_details where person_id = '10000000-0000-4000-8000-000000000008') from public.people where full_name = 'Test Already Listed'$$),
  '1 test.listed@example.test', 'Someone already in the directory is invited on her own record, not duplicated');
insert into public.person_details (person_id, email) values ('10000000-0000-4000-8000-000000000008', 'test.on.file@example.test')
  on conflict (person_id) do update set email = excluded.email;
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000004',
  $$select public.invite_member('test.on.file@example.test', 'Different Name', 'resident')$$,
  $$select person_id::text from public.invitations where email = 'test.on.file@example.test'$$),
  '10000000-0000-4000-8000-000000000008', 'An email already on file finds the person it belongs to');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000004', null,
  $$select public.invite_member('test.on.file@example.test', null, 'resident', '10000000-0000-4000-8000-000000000002')::text$$),
  'error: This email belongs to someone else in the directory', 'An email on file for one person cannot be given to another');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000004', null,
  $$select public.invite_member('test.kelvin.' || U&'\212A' || '@example.test', 'Test Lookalike', 'resident')::text$$),
  'error: That email address does not look right', 'An email with lookalike characters cannot be invited');

-- ---- cancelling ----------------------------------------------------------------------------------

-- Inviting stores her email; the fixture's invitation was written directly, so add it here.
insert into public.person_details (person_id, email) values ('10000000-0000-4000-8000-000000000007', 'test.new.arrival@example.test');

select is(pg_temp.value_as('20000000-0000-4000-8000-000000000004',
  $$select public.cancel_invitation('84000000-0000-4000-8000-000000000001')$$,
  $$select (select count(*) from public.invitations where id = '84000000-0000-4000-8000-000000000001') || ' ' || (select active from public.people where id = '10000000-0000-4000-8000-000000000007')$$),
  '0 false', 'Cancelling an invitation also takes the person out of the directory');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000004',
  $$select public.cancel_invitation('84000000-0000-4000-8000-000000000001'), public.invite_member('test.new.arrival@example.test', 'Test New Arrival', 'resident')$$,
  $$select (select active from public.people where id = '10000000-0000-4000-8000-000000000007') || ' ' || (select count(*) from public.people where full_name = 'Test New Arrival')$$),
  'true 1', 'Inviting again after a cancel brings the same person back, with no duplicate');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000004',
  $$delete from public.invitations where id = '84000000-0000-4000-8000-000000000001'$$),
  'denied', 'Invitations are cancelled only through the cancel action, never deleted directly');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000005', null,
  $$select public.cancel_invitation('84000000-0000-4000-8000-000000000001')::text$$),
  'error: Only the office can cancel an invitation', 'Only the office cancels an invitation');

-- ---- lock 1: before a login is created ------------------------------------------------------------

select is(private.before_user_created('{"user": {"email": "test.stranger@example.test"}}') -> 'error' ->> 'message',
  'This email has not been invited to Creston Hub. Please ask the office.',
  'Someone not invited is refused before any login is created');
select is(private.before_user_created('{"user": {"email": "Test.New.Arrival@Example.test"}}'), '{}'::jsonb,
  'An invited person is let through, whatever capitals she types');
select is(private.before_user_created(jsonb_build_object('user', jsonb_build_object('email', 'test.new.arrival@example.' || U&'\212A' || 'est'))) -> 'error' ->> 'http_code', '403',
  'A lookalike of an invited email is refused');
select is(private.before_user_created('{"user": {"phone": "+61400000099"}}') -> 'error' ->> 'http_code', '403',
  'A sign up with no email (phone or anonymous) is refused');
insert into public.invitations (email, kind, person_id)
  values ('test.left@example.test', 'resident', '10000000-0000-4000-8000-000000000003');
select is(private.before_user_created('{"user": {"email": "test.left@example.test"}}') -> 'error' ->> 'http_code', '403',
  'An invitation for someone who has since left no longer lets her in');
select ok(not has_function_privilege('authenticated', 'private.before_user_created(jsonb)', 'execute')
  and not has_function_privilege('anon', 'private.before_user_created(jsonb)', 'execute')
  and has_function_privilege('supabase_auth_admin', 'private.before_user_created(jsonb)', 'execute'),
  'Only Supabase Auth itself can run the invitation check');

-- ---- lock 2: proving the inbox ----------------------------------------------------------------------

insert into auth.users (id, email) values ('20000000-0000-4000-8000-000000000021', 'Test.New.Arrival@example.test');
select is((select count(*) from public.accounts where id = '20000000-0000-4000-8000-000000000021'), 0::bigint,
  'Asking for a code, or signing up with a password, creates no login before the inbox is proven');
update auth.users set email_confirmed_at = now() where id = '20000000-0000-4000-8000-000000000021';
select is((select kind::text || ' ' || person_id from public.accounts where id = '20000000-0000-4000-8000-000000000021'),
  'resident 10000000-0000-4000-8000-000000000007',
  'Once she types the code from her inbox, her login is created as the right person and kind');
select ok((select accepted_at is not null from public.invitations where id = '84000000-0000-4000-8000-000000000001'),
  'The invitation is marked as used');
select is(private.before_user_created('{"user": {"email": "test.new.arrival@example.test"}}') -> 'error' ->> 'http_code', '403',
  'A used invitation cannot let a second login in');
select is(pg_temp.count_with_password('20000000-0000-4000-8000-000000000021', 'select count(*) from public.people'), 0::bigint,
  'A session signed in with a password reads nothing, even on a real login, so a password set by someone else opens nothing');
select is(pg_temp.count_as('20000000-0000-4000-8000-000000000021', 'select count(*) from public.people') > 0, true,
  'The same login signed in with her emailed code reads the directory');

insert into auth.users (id, email, email_confirmed_at) values ('20000000-0000-4000-8000-000000000022', 'test.stranger@example.test', now());
select is(
  (select count(*) from public.accounts where id = '20000000-0000-4000-8000-000000000022')
  + pg_temp.count_as('20000000-0000-4000-8000-000000000022', 'select count(*) from public.people'),
  0::bigint,
  'Even if the first lock were switched off, someone not invited gets no login and reads nothing');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000004',
  $$select public.invite_member('test.stranger@example.test', 'Test Late Invite', 'resident')$$,
  $$select kind::text from public.accounts where id = '20000000-0000-4000-8000-000000000022'$$),
  'resident', 'Someone left without a login by a cancelled invitation can be invited again, and is linked at once');

delete from public.accounts where id = '20000000-0000-4000-8000-000000000007';
insert into public.invitations (email, kind) values ('test.committee@example.test', 'committee');
insert into auth.users (id, email, email_confirmed_at) values ('20000000-0000-4000-8000-000000000023', 'test.committee@example.test', now());
select is((select kind::text || ' ' || coalesce(person_id::text, 'no person') from public.accounts where id = '20000000-0000-4000-8000-000000000023'),
  'committee no person', 'The committee invitation creates the shared committee login, which belongs to no person');

select * from finish();
rollback;
