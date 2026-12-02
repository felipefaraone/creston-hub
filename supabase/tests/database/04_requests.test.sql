-- Requests. Hard boundary 1 and the cook's empty inbox are enforced by the database.
begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

select enum_has_labels('public', 'request_kind',
  array['cover', 'car', 'broken', 'guest', 'meal_feedback', 'message', 'other'],
  'Request types are exactly: cover, car, broken, guest, meal feedback, message, something else');

select is_empty(
  $$ select e.enumlabel::text from pg_enum e
     join pg_type t on t.oid = e.enumtypid
     where t.typnamespace = 'public'::regnamespace
       and e.enumlabel ~* '(misconduct|wellbeing|welfare|harass|assault|complaint|disclos|incident|report_person)' $$,
  'No request type exists for misconduct or wellbeing (the UNSW portal handles disclosures)'
);

select throws_ok(
  $$ insert into public.requests (kind, route_to, subject) values ('message', 'cook', 'Test') $$,
  '23514', null,
  'No request can be routed to the cook'
);

select throws_ok(
  $$ insert into public.requests (kind, route_to, subject) values ('meal_feedback', 'admin', 'Test') $$,
  '23514', null,
  'Meal feedback always goes to housekeeping'
);

select throws_ok(
  $$ insert into public.requests (kind, route_to, subject) values ('cover', 'admin', 'Test') $$,
  '23514', null,
  'A cover request must name the duty it is for'
);

select throws_ok(
  $$ insert into public.requests (kind, route_to, subject, status) values ('broken', 'admin', 'Test', 'done') $$,
  '23514', null,
  'A finished request records when it was closed'
);

select lives_ok(
  $$ insert into public.requests (kind, route_to, subject) values ('broken', 'housekeeping', 'Test shower tap') $$,
  'A broken report goes to housekeeping'
);

select throws_ok(
  $$ insert into public.requests (kind, route_to, subject) values ('car', 'housekeeping', 'Test car') $$,
  '23514', null,
  'Asking for the car goes to the office, where the dean picks it up'
);

select * from finish();
rollback;
