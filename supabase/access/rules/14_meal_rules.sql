-- Rule tests: meal deadlines, the usual week, away and guests (003 §2, prototype v4.2, review of
-- 2 December 2026). Meal deadline logic: reviewed by a fresh session before merge (doc 12).
--
-- Every deadline used here falls at midnight, so no test depends on the time of day it runs.
-- "today" is today in Sydney. Dates far in the past are always closed, far in the future open.
--
-- Settings used:
--   A  every meal closes at midnight at the start of its day: today closed, tomorrow onwards open.
--   P  packed lunch closes at midnight the day before, lunch at midnight on the day: tomorrow's
--      packed lunch is closed while tomorrow's lunch is open.
--   B  the same numbers as P, used for the usual week: tomorrow's breakfast is still open but
--      tomorrow's packed lunch, later that day, has closed (deadlines out of meal order).
begin;
create extension if not exists pgtap with schema extensions;
select plan(37);

-- @fixture

create function pg_temp.deadlines(breakfast int, packed int, lunch int, dinner int) returns void
language sql
as $$
  update public.settings set value = jsonb_build_object('days_before', breakfast, 'at', '00:00') where key = 'meal.breakfast.closes';
  update public.settings set value = jsonb_build_object('days_before', packed, 'at', '00:00') where key = 'meal.packed_lunch.closes';
  update public.settings set value = jsonb_build_object('days_before', lunch, 'at', '00:00') where key = 'meal.lunch.closes';
  update public.settings set value = jsonb_build_object('days_before', dinner, 'at', '00:00') where key = 'meal.dinner.closes';
$$;

select pg_temp.deadlines(0, 0, 0, 0); -- A

-- ---- marking ----------------------------------------------------------------------------

select is(pg_temp.attempt('20000000-0000-4000-8000-000000000001',
  $$insert into public.meal_overrides (person_id, on_date, meal, eating, variant) values ('10000000-0000-4000-8000-000000000001', '2099-02-10', 'lunch', true, 'normal')$$),
  'allowed', 'A resident can mark her own meal while it is open');
select is(pg_temp.error_as('20000000-0000-4000-8000-000000000001',
  $$insert into public.meal_overrides (person_id, on_date, meal, eating, variant) values ('10000000-0000-4000-8000-000000000001', '2000-01-10', 'lunch', true, 'normal')$$),
  'This meal has closed', 'A resident cannot mark a meal that has closed');

insert into public.meal_overrides (person_id, on_date, meal, eating, variant)
  values ('10000000-0000-4000-8000-000000000001', '2000-01-11', 'dinner', true, 'normal');
select is(pg_temp.error_as('20000000-0000-4000-8000-000000000001',
  $$delete from public.meal_overrides where person_id = '10000000-0000-4000-8000-000000000001' and on_date = '2000-01-11'$$),
  'This meal has closed', 'A resident cannot clear a mark once the meal has closed');
select is(pg_temp.error_as('20000000-0000-4000-8000-000000000001',
  $$update public.meal_overrides set on_date = '2099-02-11' where person_id = '10000000-0000-4000-8000-000000000001' and on_date = '2099-01-10'$$),
  'A mark cannot be moved to another day or meal', 'A mark cannot be moved to another day');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000001',
  $$insert into public.meal_overrides (person_id, on_date, meal, eating, variant) values ('10000000-0000-4000-8000-000000000002', '2099-02-10', 'lunch', true, 'normal')$$),
  'denied', 'A resident cannot mark another resident''s meal');

select is(pg_temp.attempt('20000000-0000-4000-8000-000000000005',
  $$insert into public.meal_overrides (person_id, on_date, meal, eating, variant) values ('10000000-0000-4000-8000-000000000002', '2000-01-12', 'dinner', false, null)$$),
  'allowed', 'Housekeeping can change any resident''s meal, even after it has closed');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000005',
  $$insert into public.meal_overrides (person_id, on_date, meal, eating, variant) values ('10000000-0000-4000-8000-000000000002', '2000-01-13', 'dinner', false, null)$$,
  $$select changed_by::text from public.meal_overrides where person_id = '10000000-0000-4000-8000-000000000002' and on_date = '2000-01-13'$$),
  '20000000-0000-4000-8000-000000000005', 'A change by housekeeping is recorded as hers, so the resident can be told');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000001',
  $$insert into public.meal_overrides (person_id, on_date, meal, eating, variant, changed_by) values ('10000000-0000-4000-8000-000000000001', '2099-02-12', 'dinner', true, 'normal', '20000000-0000-4000-8000-000000000005')$$,
  $$select changed_by::text from public.meal_overrides where person_id = '10000000-0000-4000-8000-000000000001' and on_date = '2099-02-12'$$),
  '20000000-0000-4000-8000-000000000001', 'A resident cannot pretend housekeeping changed her meal');

-- ---- usual week ----------------------------------------------------------------------------

select is(pg_temp.value_as('20000000-0000-4000-8000-000000000001', null,
  $$select starts_date::text || ' ' || starts_meal from public.set_my_usual_week('[{"weekday": 1, "meal": "dinner", "variant": "late"}]')$$),
  ((private.college_today() + 1)::text || ' breakfast'),
  'A new usual week starts right after the last meal that has closed');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000001',
  $$select public.set_my_usual_week('[{"weekday": 1, "meal": "dinner", "variant": "late"}]'), public.set_my_usual_week('[{"weekday": 2, "meal": "lunch", "variant": "packed"}]')$$,
  $$select count(*)::text from public.meal_patterns where person_id = '10000000-0000-4000-8000-000000000001'$$),
  '2', 'Saving the usual week twice before it starts keeps one new version, not two');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000001',
  $$select public.set_my_usual_week('[{"weekday": 1, "meal": "dinner", "variant": "late"}]'), public.set_my_usual_week('[{"weekday": 2, "meal": "lunch", "variant": "packed"}]')$$,
  $$select string_agg(s.weekday || ' ' || s.meal || ' ' || s.variant, ', ') from public.meal_pattern_slots s join public.meal_patterns p on p.id = s.pattern_id where p.person_id = '10000000-0000-4000-8000-000000000001' and p.applies_from_date > '2026-01-01'$$),
  '2 lunch packed', 'The second save replaces the first');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000004', null,
  $$select starts_meal::text from public.set_my_usual_week('[]')$$),
  'error: Only an active resident can do this', 'Staff do not set a usual week');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000001', null,
  $$select starts_meal::text from public.set_my_usual_week(null)$$),
  'error: slots must be a list', 'A missing week is refused rather than saved as not eating at all');

select pg_temp.deadlines(0, 1, 0, 0); -- B
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000001', null,
  $$select starts_date::text || ' ' || starts_meal from public.set_my_usual_week('[]')$$),
  ((private.college_today() + 1)::text || ' dinner'),
  'When deadlines close out of order, the usual week still never rewrites a closed meal');

select pg_temp.deadlines(0, 0, 0, 0); -- A
insert into public.meal_patterns (person_id, applies_from_date, applies_from_meal)
  values ('10000000-0000-4000-8000-000000000001', private.college_today() + 3, 'lunch');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000001', null,
  $$select starts_date::text || ' ' || starts_meal from public.set_my_usual_week('[]')$$),
  ((private.college_today() + 3)::text || ' lunch'),
  'A new save never starts before a version already saved, even after the office relaxes a deadline');
delete from public.meal_patterns where person_id = '10000000-0000-4000-8000-000000000001' and applies_from_date > '2026-01-01';

-- ---- packed lunch (P) ------------------------------------------------------------------------

select pg_temp.deadlines(0, 1, 0, 0); -- P
select is(pg_temp.error_as('20000000-0000-4000-8000-000000000001',
  format($$insert into public.meal_overrides (person_id, on_date, meal, eating, variant) values ('10000000-0000-4000-8000-000000000001', %L, 'lunch', true, 'packed')$$, private.college_today() + 1)),
  'This meal has closed', 'A resident cannot switch to packed lunch after packed lunch has closed');
insert into public.meal_overrides (person_id, on_date, meal, eating, variant)
  values ('10000000-0000-4000-8000-000000000001', private.college_today() + 1, 'lunch', true, 'packed');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000001',
  format($$update public.meal_overrides set variant = 'normal' where person_id = '10000000-0000-4000-8000-000000000001' and on_date = %L and meal = 'lunch'$$, private.college_today() + 1)),
  'allowed', 'A resident can switch from packed back to normal lunch while lunch is open');

update public.meal_overrides set eating = false, variant = null
  where person_id = '10000000-0000-4000-8000-000000000001' and on_date = private.college_today() + 1 and meal = 'lunch';
insert into public.meal_pattern_slots (pattern_id, weekday, meal, variant)
  values ('70000000-0000-4000-8000-000000000001', extract(isodow from private.college_today() + 1)::smallint, 'lunch', 'packed');
select is(pg_temp.error_as('20000000-0000-4000-8000-000000000001',
  format($$delete from public.meal_overrides where person_id = '10000000-0000-4000-8000-000000000001' and on_date = %L and meal = 'lunch'$$, private.college_today() + 1)),
  'This meal has closed', 'Clearing a mark cannot bring back a usual week choice that has closed');

-- ---- away (A) ---------------------------------------------------------------------------------

select pg_temp.deadlines(0, 0, 0, 0); -- A
insert into public.meal_overrides (person_id, on_date, meal, eating, variant)
  values ('10000000-0000-4000-8000-000000000001', private.college_today(), 'breakfast', true, 'normal');

select is(pg_temp.value_as('20000000-0000-4000-8000-000000000001',
  format('select public.set_away(%L, %L)', private.college_today(), private.college_today() + 1),
  $$select count(*)::text from public.meal_overrides where person_id = '10000000-0000-4000-8000-000000000001' and absence_id is not null$$),
  '3', 'Going away clears only the meals still open in the range');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000001',
  format('select public.set_away(%L, %L)', private.college_today(), private.college_today() + 1),
  format($$select eating::text from public.meal_overrides where person_id = '10000000-0000-4000-8000-000000000001' and on_date = %L and meal = 'breakfast'$$, private.college_today())),
  'true', 'A meal that has already closed stays counted when she goes away');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000001',
  format('select public.cancel_away(public.set_away(%L, %L))', private.college_today(), private.college_today() + 1),
  format($$select count(*)::text from public.meal_overrides where person_id = '10000000-0000-4000-8000-000000000001' and on_date between %L and %L$$, private.college_today(), private.college_today() + 1)),
  '1', 'Coming back early returns the open meals to her usual week');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000001',
  format('select public.cancel_away(public.set_away(%L, %L))', private.college_today(), private.college_today() + 3),
  format($$select ends_on::text from public.absences where person_id = '10000000-0000-4000-8000-000000000001' and starts_on = %L$$, private.college_today())),
  private.college_today()::text, 'Coming back early keeps the record of the days already away');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000001',
  format($$select public.set_away(%L, %L); update public.meal_overrides set eating = true, variant = 'normal' where person_id = '10000000-0000-4000-8000-000000000001' and on_date = %L and meal = 'dinner'$$,
         private.college_today() + 1, private.college_today() + 2, private.college_today() + 1),
  format($$select (absence_id is null)::text from public.meal_overrides where person_id = '10000000-0000-4000-8000-000000000001' and on_date = %L and meal = 'dinner'$$, private.college_today() + 1)),
  'true', 'Marking a meal while away takes it out of the away period, so coming back does not erase it');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000001', null,
  $$select public.set_away('2000-01-01', '2000-01-02')::text$$),
  'error: Away cannot start in the past', 'Away cannot start in the past');
select ok(pg_temp.value_as('20000000-0000-4000-8000-000000000001', null,
  $$select public.set_away('2099-02-02', '2099-02-05')::text$$) like '%absences_do_not_overlap%',
  'Two away periods cannot overlap');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000001', null,
  $$select public.cancel_away('71000000-0000-4000-8000-000000000002')::text$$),
  'error: That away period is not yours', 'A resident cannot end another resident''s away period');

-- ---- guests -----------------------------------------------------------------------------------
-- A resident asks for a guest only through ask_for_guest (review of 4 December 2026, M1 and L4).

update public.settings set value = '1' where key = 'guest.notice_days';
select is(pg_temp.error_as('20000000-0000-4000-8000-000000000001',
  format($$select public.ask_for_guest(%L, 'dinner', 'Test Friend')$$, private.college_today())),
  'Guests need 1 day(s) notice', 'A guest needs the notice set in settings');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000001',
  format($$select public.ask_for_guest(%L, 'dinner', 'Test Friend')$$, private.college_today() + 1),
  $$select count(*)::text from public.guest_meals g join public.requests r on r.id = g.request_id
    where g.guest_names = 'Test Friend' and g.guests = 1 and g.status = 'requested'
      and r.kind = 'guest' and r.route_to = 'housekeeping' and r.status = 'open'$$),
  '1', 'Asking for a guest for tomorrow makes the request to housekeeping and the counted guest together');
select is(pg_temp.error_as('20000000-0000-4000-8000-000000000001',
  format($$select public.ask_for_guest(%L, 'breakfast', 'Test Friend')$$, private.college_today() + 2)),
  'Guests come to lunch or dinner', 'Guests come to lunch or dinner only');
select is(pg_temp.error_as('20000000-0000-4000-8000-000000000001',
  format($$select public.ask_for_guest(%L, 'lunch', '  ')$$, private.college_today() + 2)),
  'Give your friend''s name', 'A guest needs a name');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000001',
  format($$insert into public.guest_meals (request_id, host_person_id, on_date, meal, guests) values ('60000000-0000-4000-8000-000000000008', '10000000-0000-4000-8000-000000000001', %L, 'dinner', 20)$$, private.college_today() + 2)),
  'denied', 'A resident cannot add guest rows directly, only by asking for a guest');
select is(pg_temp.error_as('20000000-0000-4000-8000-000000000004',
  format($$select public.ask_for_guest(%L, 'dinner', 'Test Friend')$$, private.college_today() + 2)),
  'Only an active resident can do this', 'Only residents host guests');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000005',
  format($$insert into public.guest_meals (request_id, host_person_id, on_date, meal, guests) values ('60000000-0000-4000-8000-000000000009', '10000000-0000-4000-8000-000000000002', %L, 'dinner', 1)$$, private.college_today())),
  'allowed', 'Housekeeping can add a guest on the day');

insert into public.guest_meals (request_id, host_person_id, on_date, meal, guests, guest_names)
  values ('60000000-0000-4000-8000-000000000008', '10000000-0000-4000-8000-000000000001', private.college_today() + 3, 'lunch', 1, 'Test Waiting');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000001',
  $$update public.requests set status = 'withdrawn' where id = '60000000-0000-4000-8000-000000000008'$$,
  $$select count(*)::text from public.guest_meals where request_id = '60000000-0000-4000-8000-000000000008'$$),
  '0', 'Withdrawing a guest request takes the guest off the count in the same step');
update public.guest_meals set status = 'confirmed' where request_id = '60000000-0000-4000-8000-000000000008';
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000001',
  $$update public.requests set status = 'withdrawn' where id = '60000000-0000-4000-8000-000000000008'$$,
  $$select count(*)::text from public.guest_meals where request_id = '60000000-0000-4000-8000-000000000008'$$),
  '0', 'Withdrawing takes a confirmed guest off the count too');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000005',
  $$update public.requests set status = 'declined', closed_at = now() where id = '60000000-0000-4000-8000-000000000008'$$,
  $$select status::text from public.guest_meals where request_id = '60000000-0000-4000-8000-000000000008'$$),
  'declined', 'When housekeeping declines a guest request, the guest is marked declined and no longer counted');
update public.guest_meals set on_date = private.college_today() where request_id = '60000000-0000-4000-8000-000000000008';
select is(pg_temp.error_as('20000000-0000-4000-8000-000000000004',
  $$update public.requests set status = 'declined', closed_at = now() where id = '60000000-0000-4000-8000-000000000008'$$),
  'no error', 'The office can decline a guest for today: notice applies to asking, not to an answer');

select * from finish();
rollback;
