-- Resident review of 11 December 2026 (migration 24, change record 007). All rows are invented.
begin;
create extension if not exists pgtap with schema extensions;
select plan(15);
grant usage on schema extensions to authenticated;

insert into auth.users (id) values
  ('79000000-0000-4000-8000-00000000000a'), ('79000000-0000-4000-8000-00000000000b'),
  ('79000000-0000-4000-8000-00000000000e'), ('79000000-0000-4000-8000-00000000000f');
insert into public.people (id, full_name, active) values
  ('69000000-0000-4000-8000-00000000000a', 'Test Resident A', true),
  ('69000000-0000-4000-8000-00000000000b', 'Test Tutor B', true),
  ('69000000-0000-4000-8000-00000000000e', 'Test Office', true),
  ('69000000-0000-4000-8000-00000000000f', 'Test Leaver', true);
insert into public.accounts (id, kind, person_id) values
  ('79000000-0000-4000-8000-00000000000a', 'resident', '69000000-0000-4000-8000-00000000000a'),
  ('79000000-0000-4000-8000-00000000000b', 'resident', '69000000-0000-4000-8000-00000000000b'),
  ('79000000-0000-4000-8000-00000000000e', 'admin', '69000000-0000-4000-8000-00000000000e'),
  ('79000000-0000-4000-8000-00000000000f', 'resident', '69000000-0000-4000-8000-00000000000f');
insert into public.person_details (person_id, email, mobile, room) values
  ('69000000-0000-4000-8000-00000000000a', 'a@example.test', '+61400000001', 'Room A'),
  ('69000000-0000-4000-8000-00000000000b', 'b@example.test', '+61400000002', 'Room B'),
  ('69000000-0000-4000-8000-00000000000f', 'f@example.test', '+61400000009', 'Room F');

create function pg_temp.as_member(account text, stmt text) returns text
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', account, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  execute stmt;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return 'allowed';
exception when others then
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return sqlerrm;
end;
$$;

create function pg_temp.seen_by(account text) returns text
language plpgsql as $$
declare
  out text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', account, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select string_agg(email || ' ' || coalesce(mobile, ''), ', ' order by email) into out from public.house_contacts();
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return coalesce(out, 'nothing');
end;
$$;

-- ---- Contact shared with the house ---------------------------------------------------------
select is(pg_temp.seen_by('79000000-0000-4000-8000-00000000000a'), 'nothing',
  'Nobody''s email or mobile is shown to the house until she chooses to share it');
select is(pg_temp.as_member('79000000-0000-4000-8000-00000000000b',
  $$update public.person_details set share_contact = true where person_id = '69000000-0000-4000-8000-00000000000b'$$),
  'allowed', 'She turns on sharing her own email and mobile');
select is(pg_temp.seen_by('79000000-0000-4000-8000-00000000000a'), 'b@example.test +61400000002',
  'The house then sees her email and mobile, and only hers');
select is(pg_temp.as_member('79000000-0000-4000-8000-00000000000a',
  $$update public.person_details set share_contact = true where person_id = '69000000-0000-4000-8000-00000000000b'$$),
  'allowed', 'Another resident''s attempt to change her sharing touches no row');
select is((select share_contact from public.person_details where person_id = '69000000-0000-4000-8000-00000000000a'),
  false, 'and her own setting is untouched');
select is(pg_temp.as_member('79000000-0000-4000-8000-00000000000b',
  $$update public.person_details set room = 'Room Z' where person_id = '69000000-0000-4000-8000-00000000000b'$$),
  'Only your mobile and whether you share it can be changed here', 'Sharing does not let her change her room');
update public.person_details set share_contact = true where person_id = '69000000-0000-4000-8000-00000000000f';
update public.people set active = false, deactivated_at = now() where id = '69000000-0000-4000-8000-00000000000f';
select is(pg_temp.seen_by('79000000-0000-4000-8000-00000000000a'), 'b@example.test +61400000002',
  'Someone who has left is never shown, even if she had shared');
select is(pg_temp.seen_by('79000000-0000-4000-8000-00000000000f'), 'nothing',
  'Someone who has left sees nobody''s contact');
select ok(not exists (
    select 1 from information_schema.routines r
    join information_schema.parameters p on p.specific_name = r.specific_name
    where r.routine_name = 'house_contacts' and p.parameter_mode = 'OUT' and p.parameter_name in ('room', 'under18')),
  'The house never sees a room or the under 18 flag through shared contacts');

-- ---- Guests: dietary code and a note -------------------------------------------------------
update public.settings set value = '0' where key = 'guest.notice_days';
select is(pg_temp.as_member('79000000-0000-4000-8000-00000000000a',
  format($$select public.ask_for_guest(%L, 'dinner', 'Test Friend', 'gluten_free', 'She is coming from the library')$$,
         private.college_today() + 2)),
  'allowed', 'She asks for a guest with a dietary code and a note');
select is((select diet::text from public.guest_meals where guest_names = 'Test Friend'), 'gluten_free',
  'The guest''s dietary code is kept with her place at the meal');
select is((select body from public.requests where kind = 'guest' and subject like 'Test Friend%'),
  'She is coming from the library', 'The note opens the conversation with housekeeping');
select is(pg_temp.as_member('79000000-0000-4000-8000-00000000000a',
  format($$select public.ask_for_guest(%L, 'lunch', 'Plain Friend')$$, private.college_today() + 2)),
  'allowed', 'A guest without a code or a note still works as before');
select is(pg_temp.as_member('79000000-0000-4000-8000-00000000000a',
  format($$select public.ask_for_guest(%L, 'lunch', 'Long Note', null, %L)$$, private.college_today() + 2, repeat('x', 501))),
  'Keep the note short', 'A note is at most 500 characters');

-- ---- Events: a link out must be a secure address --------------------------------------------
select throws_ok(
  $$insert into public.events (title, starts_at, more_url) values ('Retreat', now() + interval '3 days', 'http://example.test/pay')$$,
  '23514', null, 'An event link must start with https');

select * from finish();
rollback;
