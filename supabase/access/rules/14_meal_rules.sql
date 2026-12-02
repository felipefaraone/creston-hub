-- Rule tests: meal deadlines, the usual week, away and guests (003 §2, prototype v4.2).
-- Meal deadline logic: reviewed by a fresh session before merge (doc 12).
-- Deadlines are settings, so each test sets the ones it needs. Dates far in the past are always
-- closed; dates far in the future are always open.
begin;
create extension if not exists pgtap with schema extensions;
select plan(23);

-- @fixture

-- Deadlines used below, relative to today in Sydney:
--   breakfast and packed lunch: closed for today and tomorrow (midnight the day before)
--   lunch and dinner:           open until 23:59 on the day
update public.settings set value = '{"days_before": 1, "at": "00:00"}' where key in ('meal.breakfast.closes', 'meal.packed_lunch.closes');
update public.settings set value = '{"days_before": 0, "at": "23:59"}' where key in ('meal.lunch.closes', 'meal.dinner.closes');

-- ---- marking ----------------------------------------------------------------------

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

select is(pg_temp.error_as('20000000-0000-4000-8000-000000000001',
  format($$insert into public.meal_overrides (person_id, on_date, meal, eating, variant) values ('10000000-0000-4000-8000-000000000001', %L, 'lunch', true, 'packed')$$, private.college_today() + 1)),
  'This meal has closed', 'A resident cannot switch to packed lunch after packed lunch has closed');
insert into public.meal_overrides (person_id, on_date, meal, eating, variant)
  values ('10000000-0000-4000-8000-000000000001', private.college_today() + 1, 'lunch', true, 'packed');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000001',
  format($$update public.meal_overrides set variant = 'normal' where person_id = '10000000-0000-4000-8000-000000000001' and on_date = %L and meal = 'lunch'$$, private.college_today() + 1)),
  'allowed', 'A resident can switch from packed back to normal lunch while lunch is open');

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
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000001',
  $$insert into public.meal_overrides (person_id, on_date, meal, eating, variant) values ('10000000-0000-4000-8000-000000000002', '2099-02-10', 'lunch', true, 'normal')$$),
  'denied', 'A resident cannot mark another resident''s meal');

-- ---- usual week -------------------------------------------------------------------------

select is(pg_temp.value_as('20000000-0000-4000-8000-000000000001', null,
  $$select starts_date::text || ' ' || starts_meal from public.set_my_usual_week('[{"weekday": 1, "meal": "dinner", "variant": "late"}]')$$),
  (private.college_today()::text || ' dinner'),
  'A new usual week starts from the first meal where every choice is still open');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000001',
  $$select public.set_my_usual_week('[{"weekday": 1, "meal": "dinner", "variant": "late"}]'), public.set_my_usual_week('[{"weekday": 2, "meal": "lunch", "variant": "packed"}]')$$,
  $$select count(*)::text from public.meal_patterns where person_id = '10000000-0000-4000-8000-000000000001'$$),
  '2', 'Saving the usual week twice before it starts keeps one new version, not two');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000001',
  $$select public.set_my_usual_week('[{"weekday": 1, "meal": "dinner", "variant": "late"}]'), public.set_my_usual_week('[{"weekday": 2, "meal": "lunch", "variant": "packed"}]')$$,
  $$select string_agg(s.weekday || ' ' || s.meal || ' ' || s.variant, ', ') from public.meal_pattern_slots s join public.meal_patterns p on p.id = s.pattern_id where p.person_id = '10000000-0000-4000-8000-000000000001' and p.applies_from_date <> '2099-01-01'$$),
  '2 lunch packed', 'The second save replaces the first');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000004', null,
  $$select starts_meal::text from public.set_my_usual_week('[]')$$),
  'error: Only an active resident can do this', 'Staff do not set a usual week');

-- ---- away ----------------------------------------------------------------------------------

insert into public.meal_overrides (person_id, on_date, meal, eating, variant)
  values ('10000000-0000-4000-8000-000000000001', private.college_today(), 'breakfast', true, 'normal');

select is(pg_temp.value_as('20000000-0000-4000-8000-000000000001',
  format('select public.set_away(%L, %L)', private.college_today(), private.college_today() + 1),
  $$select count(*)::text from public.meal_overrides where person_id = '10000000-0000-4000-8000-000000000001' and absence_id is not null$$),
  '4', 'Going away clears only the meals still open in the range');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000001',
  format('select public.set_away(%L, %L)', private.college_today(), private.college_today() + 1),
  format($$select eating::text from public.meal_overrides where person_id = '10000000-0000-4000-8000-000000000001' and on_date = %L and meal = 'breakfast'$$, private.college_today())),
  'true', 'A meal that has already closed stays counted when she goes away');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000001',
  format('select public.cancel_away(public.set_away(%L, %L))', private.college_today(), private.college_today() + 1),
  format($$select count(*)::text from public.meal_overrides where person_id = '10000000-0000-4000-8000-000000000001' and on_date between %L and %L$$, private.college_today(), private.college_today() + 1)),
  '1', 'Coming back early returns the open meals to her usual week');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000001', null,
  $$select public.set_away('2000-01-01', '2000-01-02')::text$$),
  'error: Away cannot start in the past', 'Away cannot start in the past');
select ok(pg_temp.value_as('20000000-0000-4000-8000-000000000001', null,
  $$select public.set_away('2099-02-02', '2099-02-05')::text$$) like '%absences_do_not_overlap%',
  'Two away periods cannot overlap');
select is(pg_temp.value_as('20000000-0000-4000-8000-000000000001', null,
  $$select public.cancel_away('71000000-0000-4000-8000-000000000002')::text$$),
  'error: That away period is not yours', 'A resident cannot end another resident''s away period');

-- ---- guests ----------------------------------------------------------------------------------

update public.settings set value = '1' where key = 'guest.notice_days';
select is(pg_temp.error_as('20000000-0000-4000-8000-000000000001',
  format($$insert into public.guest_meals (request_id, host_person_id, on_date, meal, guests) values ('60000000-0000-4000-8000-000000000008', '10000000-0000-4000-8000-000000000001', %L, 'dinner', 1)$$, private.college_today())),
  'Guests need 1 day(s) notice', 'A guest needs the notice set in settings');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000001',
  format($$insert into public.guest_meals (request_id, host_person_id, on_date, meal, guests) values ('60000000-0000-4000-8000-000000000008', '10000000-0000-4000-8000-000000000001', %L, 'dinner', 1)$$, private.college_today() + 1)),
  'allowed', 'A guest for tomorrow is accepted');
select is(pg_temp.attempt('20000000-0000-4000-8000-000000000005',
  format($$insert into public.guest_meals (request_id, host_person_id, on_date, meal, guests) values ('60000000-0000-4000-8000-000000000009', '10000000-0000-4000-8000-000000000002', %L, 'dinner', 1)$$, private.college_today())),
  'allowed', 'Housekeeping can add a guest on the day');

select * from finish();
rollback;
