-- Rule tests: requests and their conversations.
-- Fixture requests: q1 R1 to office, q2 R2 to office, q3 R2 broken (housekeeping), q4 R2 open
-- cover (office), q5 housekeeping to R1, q6 and q8 R1 guests, q7 and q9 R2 guests, q10 committee
-- to office.
begin;
create extension if not exists pgtap with schema extensions;
select plan(31);

-- @fixture

-- Who sees what
select is(pg_temp.count_as('20000000-0000-4000-8000-000000000001', 'select count(*) from public.requests'), 5::bigint,
  'A resident sees her own requests, those addressed to her, and other residents'' open cover requests');
select is(pg_temp.count_as('20000000-0000-4000-8000-000000000001',
  $$select count(*) from public.requests where id in ('60000000-0000-4000-8000-000000000002', '60000000-0000-4000-8000-000000000003')$$), 0::bigint,
  'A resident cannot see another resident''s message or broken report');
select is(pg_temp.count_as('20000000-0000-4000-8000-000000000004', 'select count(*) from public.requests'), 10::bigint,
  'The office sees every request');
select is(pg_temp.count_as('20000000-0000-4000-8000-000000000005', 'select count(*) from public.requests'), 6::bigint,
  'Housekeeping sees its own inbox only');
select is(pg_temp.count_as('20000000-0000-4000-8000-000000000005',
  $$select count(*) from public.requests where route_to = 'admin'$$), 0::bigint,
  'Housekeeping cannot see what was sent to the office');
select is(pg_temp.count_as('20000000-0000-4000-8000-000000000007', 'select count(*) from public.requests'), 1::bigint,
  'The committee login sees only its own requests');

-- Asking
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000001',
  $$insert into public.requests (kind, route_to, subject, created_by) values ('broken', 'housekeeping', 'Test lamp', '20000000-0000-4000-8000-000000000001')$$),
  'allowed', 'A resident can report something broken to housekeeping');
select ok(pg_temp.error_as('20000000-0000-4000-8000-000000000001',
  $$insert into public.requests (kind, route_to, subject, created_by) values ('broken', 'admin', 'Test lamp', '20000000-0000-4000-8000-000000000001')$$)
  like '%requests_broken_goes_to_housekeeping%',
  'A broken report always goes to housekeeping, never the office');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000001',
  $$insert into public.requests (kind, route_to, subject, created_by, about_person_id) values ('message', 'admin', 'Test', '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002')$$),
  'denied', 'A resident cannot address a request to another resident');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000005',
  $$insert into public.requests (kind, route_to, subject, created_by, about_person_id) values ('message', 'housekeeping', 'Test', '20000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000002')$$),
  'allowed', 'Housekeeping can message a resident');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000001',
  $$insert into public.requests (kind, route_to, subject, created_by, assignment_id) values ('cover', 'admin', 'Test cover', '20000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000001')$$),
  'allowed', 'A resident can ask for cover for her own duty');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000001',
  $$insert into public.requests (kind, route_to, subject, created_by, assignment_id) values ('cover', 'admin', 'Test cover', '20000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000002')$$),
  'denied', 'A resident cannot ask for cover for someone else''s duty');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000001',
  $$insert into public.requests (kind, route_to, subject, created_by, status, closed_at) values ('message', 'admin', 'Test', '20000000-0000-4000-8000-000000000001', 'done', now())$$),
  'denied', 'A resident cannot open a request already marked done');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000001',
  $$insert into public.requests (kind, route_to, subject, created_by) values ('message', 'admin', 'Test', '20000000-0000-4000-8000-000000000002')$$),
  'denied', 'Nobody can ask in someone else''s name');

select ok(pg_temp.error_as('20000000-0000-4000-8000-000000000001',
  $$insert into public.requests (kind, route_to, subject, created_by, assignment_id, body) values ('cover', 'admin', 'Test cover', '20000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000001', 'I am unwell')$$)
  like '%requests_cover_has_no_text_or_photo%',
  'A cover request carries no text, so other residents never read her reason');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000001',
  $$insert into public.requests (kind, route_to, subject, created_by, assignment_id) values ('cover', 'admin', 'Test cover', '20000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000004')$$,
  $$select route_to::text from public.requests where assignment_id = '50000000-0000-4000-8000-000000000004'$$),
  'housekeeping', 'Cover for a kitchen shift goes to housekeeping, whatever inbox the asker picks');

-- Changing a request
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000001',
  $$update public.requests set status = 'withdrawn' where id = '60000000-0000-4000-8000-000000000001'$$,
  $$select (closed_at is not null)::text from public.requests where id = '60000000-0000-4000-8000-000000000001'$$),
  'true', 'A resident can withdraw her own open request, and it is recorded as closed');
select is(pg_temp.error_as('20000000-0000-4000-8000-000000000001',
  $$update public.requests set subject = 'Changed' where id = '60000000-0000-4000-8000-000000000001'$$),
  'You can only withdraw your own request while it is open', 'A resident cannot rewrite a request after sending it');
select is(pg_temp.error_as('20000000-0000-4000-8000-000000000001',
  $$update public.requests set owner = '20000000-0000-4000-8000-000000000001', status = 'claimed' where id = '60000000-0000-4000-8000-000000000001'$$),
  'You can only withdraw your own request while it is open', 'A resident cannot claim her own request');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000001',
  $$update public.requests set covered_by_person_id = '10000000-0000-4000-8000-000000000001' where id = '60000000-0000-4000-8000-000000000004'$$),
  'denied', 'A resident cannot change another resident''s cover request directly (offering comes with the cover flow)');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000005',
  $$update public.requests set owner = '20000000-0000-4000-8000-000000000005', status = 'claimed' where id = '60000000-0000-4000-8000-000000000003'$$),
  'allowed', 'Housekeeping can claim a request in its inbox');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000005',
  $$update public.requests set owner = '20000000-0000-4000-8000-000000000005', status = 'claimed' where id = '60000000-0000-4000-8000-000000000001'$$),
  'denied', 'Housekeeping cannot claim a request sent to the office');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000004',
  $$update public.requests set owner = '20000000-0000-4000-8000-000000000004', status = 'claimed' where id = '60000000-0000-4000-8000-000000000003'$$),
  'allowed', 'The office can claim any request');

select is(pg_temp.error_as('20000000-0000-4000-8000-000000000005',
  $$update public.requests set about_person_id = '10000000-0000-4000-8000-000000000001' where id = '60000000-0000-4000-8000-000000000003'$$),
  'Who a request is from or about, its kind and its duty cannot change',
  'Housekeeping cannot change who a request is about, which would show it to someone else');
select is(pg_temp.error_as('20000000-0000-4000-8000-000000000005',
  $$update public.requests set route_to = 'admin' where id = '60000000-0000-4000-8000-000000000003'$$),
  'Only the office can move a request to another inbox', 'Housekeeping cannot move a request to the office inbox');

-- Conversations
select is(pg_temp.count_as('20000000-0000-4000-8000-000000000001',
  $$select count(*) from public.request_messages where request_id = '60000000-0000-4000-8000-000000000004'$$), 0::bigint,
  'A resident sees another resident''s open cover request but not why she asked');
select is(pg_temp.count_as('20000000-0000-4000-8000-000000000001',
  $$select count(*) from public.request_messages where request_id in ('60000000-0000-4000-8000-000000000001', '60000000-0000-4000-8000-000000000005')$$), 2::bigint,
  'A resident reads the conversation on her own request and on a message sent to her');
select is(pg_temp.count_as('20000000-0000-4000-8000-000000000005',
  $$select count(*) from public.request_messages where request_id = '60000000-0000-4000-8000-000000000001'$$), 0::bigint,
  'Housekeeping cannot read conversations in the office inbox');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000001',
  $$insert into public.request_messages (request_id, author, body) values ('60000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'Test reply')$$),
  'allowed', 'A resident can reply on her own request');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000001',
  $$insert into public.request_messages (request_id, author, body) values ('60000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000001', 'Test reply')$$),
  'denied', 'A resident cannot write into someone else''s conversation');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000001',
  $$insert into public.request_messages (request_id, author, body) values ('60000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002', 'Test reply')$$),
  'denied', 'Nobody can write in someone else''s name');

select * from finish();
rollback;
