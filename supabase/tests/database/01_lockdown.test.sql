-- What the browser can reach at all. Which rows it reaches is in 10_access_matrix and the rule tests.
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

select is_empty(
  $$ select c.relname::text from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relrowsecurity $$,
  'Every table has row level security switched on'
);

select is_empty(
  $$ select c.relname::text from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')
       and has_table_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, DELETE') $$,
  'A signed out visitor has no access to any table'
);

select is_empty(
  $$ select c.relname::text from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
       and has_table_privilege('authenticated', c.oid, 'SELECT, INSERT, UPDATE, DELETE')
       and not exists (select 1 from pg_policy p where p.polrelid = c.oid) $$,
  'Every table a signed in user can reach has at least one rule deciding which rows'
);

select set_eq(
  $$ select p.proname::text from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and has_function_privilege('authenticated', p.oid, 'EXECUTE') $$,
  array['set_my_usual_week', 'set_away', 'cancel_away', 'invite_member', 'cancel_invitation',
        'ask_for_guest', 'kitchen_marks', 'kitchen_residents', 'offer_cover', 'confirm_cover',
        'take_cake', 'give_up_cake', 'register_my_device', 'submit_my_photo', 'review_photo',
        'remove_my_photo', 'set_calendar_address', 'calendar_status', 'house_contacts'],
  'Only the usual week, away, guest, kitchen, cover and invitation functions can be called from the browser'
);

select ok(
  not has_schema_privilege('anon', 'private', 'USAGE')
  and not exists (
    select 1 from pg_proc p
    where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace)
      and has_function_privilege('anon', p.oid, 'EXECUTE')
  )
  and (select array_agg(p.proname::text order by p.proname) from pg_proc p
       where p.pronamespace = 'private'::regnamespace
         and has_function_privilege('authenticated', p.oid, 'EXECUTE'))
      = array['can_converse', 'duty_key', 'is_kind', 'my_kind', 'my_person', 'person_active', 'photos_today', 'profile_photos_today'],
  'A signed out visitor reaches no function; rules use only the eight private helpers'
);

select is_empty(
  $$ select c.relname::text from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
       and not has_table_privilege('service_role', c.oid, 'SELECT, INSERT, UPDATE, DELETE') $$,
  'The scheduled jobs can reach every table'
);

select * from finish();
rollback;
