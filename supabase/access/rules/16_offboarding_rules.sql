-- Rule tests: offboarding (doc 05 §5, doc 08 CH6). The flat access model is only as good as the
-- action that removes someone the day she leaves. Deactivation must work at once, with no
-- dependence on her session ending.
begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

-- @fixture

select is(
  (select sum(pg_temp.count_as('20000000-0000-4000-8000-000000000003', format('select count(*) from public.%I', c.relname)))
   from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'),
  0::numeric,
  'Someone who has left reads nothing in any table, even with a session still open');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000003',
  $$insert into public.requests (kind, route_to, subject, created_by) values ('message', 'admin', 'Test', '20000000-0000-4000-8000-000000000003')$$),
  'denied', 'Someone who has left cannot ask anything');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000003',
  $$insert into public.meal_overrides (person_id, on_date, meal, eating, variant) values ('10000000-0000-4000-8000-000000000003', '2099-02-10', 'lunch', true, 'normal')$$),
  'denied', 'Someone who has left cannot mark a meal');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000003', null,
  $$select public.set_away('2099-05-01', '2099-05-02')::text$$),
  'error: Only an active resident can do this', 'Someone who has left cannot set away dates');
select is(
  (select sum(pg_temp.count_as('20000000-0000-4000-8000-000000000008', format('select count(*) from public.%I', c.relname)))
   from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'),
  0::numeric,
  'Someone signed in to Supabase but never given a login by the office reads nothing');

update public.people set active = false, deactivated_at = now() where id = '10000000-0000-4000-8000-000000000002';
select is(pg_temp.count_as('20000000-0000-4000-8000-000000000002', 'select count(*) from public.people'), 0::bigint,
  'Deactivating a resident takes effect immediately, not when her session ends');
select is(pg_temp.count_as('20000000-0000-4000-8000-000000000001',
  $$select count(*) from public.people where id = '10000000-0000-4000-8000-000000000002'$$), 0::bigint,
  'Once deactivated, she disappears from everyone else''s directory');

delete from public.accounts where id = '20000000-0000-4000-8000-000000000007';
select is(pg_temp.count_as('20000000-0000-4000-8000-000000000007', 'select count(*) from public.events'), 0::bigint,
  'Removing the committee login ends its access at once, for the yearly handover to a new committee');

select * from finish();
rollback;
