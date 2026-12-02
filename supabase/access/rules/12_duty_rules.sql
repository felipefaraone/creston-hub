-- Rule tests: duties. Published duties are for everyone; drafts only for whoever writes that
-- roster. The office writes every roster except kitchen shifts; housekeeping writes kitchen
-- shifts (003 §3). Fixture: 3 published duties, 1 reception draft, 1 kitchen shift draft.
begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

-- @fixture

select is(pg_temp.count_as('20000000-0000-4000-8000-000000000001', 'select count(*) from public.assignments'), 3::bigint,
  'A resident sees published duties only, never drafts');
select is(pg_temp.count_as('20000000-0000-4000-8000-000000000006', 'select count(*) from public.assignments'), 3::bigint,
  'The cook sees published duties only');
select is(pg_temp.count_as('20000000-0000-4000-8000-000000000007', 'select count(*) from public.assignments'), 3::bigint,
  'The committee login sees published duties only');
select is(pg_temp.count_as('20000000-0000-4000-8000-000000000004', 'select count(*) from public.assignments'), 4::bigint,
  'The office sees its own drafts but not housekeeping''s kitchen drafts');
select is(pg_temp.count_as('20000000-0000-4000-8000-000000000005', 'select count(*) from public.assignments'), 4::bigint,
  'Housekeeping sees kitchen drafts but not the office''s drafts');

select is(pg_temp.attempt('20000000-0000-4000-8000-000000000004',
  $$insert into public.assignments (duty_type_id, person_id, on_date) select id, '10000000-0000-4000-8000-000000000001', '2100-01-05' from public.duty_types where key = 'reception'$$),
  'allowed', 'The office can put a resident on reception');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000004',
  $$insert into public.assignments (duty_type_id, person_id, on_date) select id, '10000000-0000-4000-8000-000000000001', '2100-01-05' from public.duty_types where key = 'kitchen_shift'$$),
  'denied', 'The office cannot write the kitchen roster');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000005',
  $$insert into public.assignments (duty_type_id, person_id, on_date) select id, '10000000-0000-4000-8000-000000000001', '2100-01-05' from public.duty_types where key = 'kitchen_shift'$$),
  'allowed', 'Housekeeping can write the kitchen roster');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000005',
  $$insert into public.assignments (duty_type_id, person_id, on_date) select id, '10000000-0000-4000-8000-000000000001', '2100-01-05' from public.duty_types where key = 'reception'$$),
  'denied', 'Housekeeping cannot write the reception roster');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000001',
  $$update public.assignments set on_date = '2099-01-09' where id = '50000000-0000-4000-8000-000000000001'$$),
  'denied', 'A resident cannot move her own duty; she asks for cover instead');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000004',
  $$update public.assignments set on_date = '2099-01-09' where id = '50000000-0000-4000-8000-000000000002'$$),
  'allowed', 'The office can move a reception duty');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000005',
  $$update public.assignments set on_date = '2099-01-09' where id = '50000000-0000-4000-8000-000000000002'$$),
  'denied', 'Housekeeping cannot move a reception duty');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000004',
  $$delete from public.assignments where id = '50000000-0000-4000-8000-000000000004'$$),
  'denied', 'The office cannot remove a kitchen shift');

select * from finish();
rollback;
