-- Meals: marks, the usual week (S3), deadlines from settings, guests and dietary labels.
-- Dates are in 2027. 3 March 2027 is a Wednesday (ISO weekday 3). All rows are invented.
begin;
create extension if not exists pgtap with schema extensions;
select plan(21);

insert into public.people (id, full_name) values
  ('00000000-0000-4000-8000-000000000001', 'Test Resident One'),
  ('00000000-0000-4000-8000-000000000002', 'Test Resident Two'),
  ('00000000-0000-4000-8000-000000000003', 'Test Resident Three');

-- ---- one mark per meal -------------------------------------------------------

insert into public.meal_overrides (person_id, on_date, meal, eating, variant)
  values ('00000000-0000-4000-8000-000000000003', '2027-03-01', 'lunch', true, 'normal');

select throws_ok(
  $$ insert into public.meal_overrides (person_id, on_date, meal, eating, variant)
     values ('00000000-0000-4000-8000-000000000003', '2027-03-01', 'lunch', true, 'packed') $$,
  '23505', null,
  'A resident has at most one mark per meal per day'
);

select throws_ok(
  $$ insert into public.meal_overrides (person_id, on_date, meal, eating, variant)
     values ('00000000-0000-4000-8000-000000000003', '2027-03-01', 'breakfast', true, 'packed') $$,
  '23514', null,
  'Packed is only for lunch'
);

select throws_ok(
  $$ insert into public.meal_overrides (person_id, on_date, meal, eating, variant)
     values ('00000000-0000-4000-8000-000000000003', '2027-03-01', 'dinner', false, 'late') $$,
  '23514', null,
  'Not eating carries no variant'
);

select enum_has_labels('public', 'meal_kind', array['breakfast', 'lunch', 'dinner'],
  'Three meals: breakfast, lunch, dinner. Supper is gone');

-- ---- the usual week, versioned (S3) ------------------------------------------

-- Version A, from 1 March breakfast: Wednesdays lunch and dinner, normal.
insert into public.meal_patterns (id, person_id, applies_from_date, applies_from_meal)
  values ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-000000000001', '2027-03-01', 'breakfast');
insert into public.meal_pattern_slots (pattern_id, weekday, meal, variant) values
  ('00000000-0000-4000-8000-0000000000f1', 3, 'lunch', 'normal'),
  ('00000000-0000-4000-8000-0000000000f1', 3, 'dinner', 'normal');

-- Version B, saved on 3 March after lunch closed, so it applies from 3 March dinner:
-- Wednesdays packed lunch and late dinner.
insert into public.meal_patterns (id, person_id, applies_from_date, applies_from_meal)
  values ('00000000-0000-4000-8000-0000000000f2', '00000000-0000-4000-8000-000000000001', '2027-03-03', 'dinner');
insert into public.meal_pattern_slots (pattern_id, weekday, meal, variant) values
  ('00000000-0000-4000-8000-0000000000f2', 3, 'lunch', 'packed'),
  ('00000000-0000-4000-8000-0000000000f2', 3, 'dinner', 'late');

-- Version C, from 17 March: an empty week (not eating at all).
insert into public.meal_patterns (id, person_id, applies_from_date, applies_from_meal)
  values ('00000000-0000-4000-8000-0000000000f3', '00000000-0000-4000-8000-000000000001', '2027-03-17', 'breakfast');

select is(
  (select variant from private.meal_marks_on('2027-03-03') where person_id = '00000000-0000-4000-8000-000000000001' and meal = 'lunch'),
  'normal'::public.meal_variant,
  'Editing the usual week does not change a meal that had already closed'
);

select is(
  (select variant from private.meal_marks_on('2027-03-03') where person_id = '00000000-0000-4000-8000-000000000001' and meal = 'dinner'),
  'late'::public.meal_variant,
  'Editing the usual week changes the meals still open that day'
);

select is(
  (select variant from private.meal_marks_on('2027-03-10') where person_id = '00000000-0000-4000-8000-000000000001' and meal = 'lunch'),
  'packed'::public.meal_variant,
  'The new usual week applies to the following weeks'
);

insert into public.meal_overrides (person_id, on_date, meal, eating)
  values ('00000000-0000-4000-8000-000000000001', '2027-03-10', 'dinner', false);

select is_empty(
  $$ select 1 from private.meal_marks_on('2027-03-10')
     where person_id = '00000000-0000-4000-8000-000000000001' and meal = 'dinner' $$,
  'Marking not eating for one day beats the usual week'
);

select is_empty(
  $$ select 1 from private.meal_marks_on('2027-03-17') where person_id = '00000000-0000-4000-8000-000000000001' $$,
  'Clearing the whole usual week means not eating'
);

select is_empty(
  $$ select 1 from private.meal_marks_on('2027-03-03') where person_id = '00000000-0000-4000-8000-000000000002' $$,
  'Nothing marked means not eating'
);

-- A deactivated resident is never counted, whatever her usual week says.
insert into public.meal_patterns (id, person_id, applies_from_date, applies_from_meal)
  values ('00000000-0000-4000-8000-0000000000f4', '00000000-0000-4000-8000-000000000003', '2027-03-01', 'breakfast');
insert into public.meal_pattern_slots (pattern_id, weekday, meal, variant)
  values ('00000000-0000-4000-8000-0000000000f4', 3, 'dinner', 'normal');
update public.people set active = false, deactivated_at = now() where id = '00000000-0000-4000-8000-000000000003';

select is_empty(
  $$ select 1 from private.meal_marks_on('2027-03-03') where person_id = '00000000-0000-4000-8000-000000000003' $$,
  'A resident who has left is never in the kitchen count'
);

-- ---- deadlines come from settings, in Sydney time ----------------------------

select set_eq(
  $$ select key from public.settings where key like 'meal.%' or key like 'guest.%' or key like 'laundry.%' $$,
  array['meal.breakfast.closes', 'meal.packed_lunch.closes', 'meal.lunch.closes', 'meal.dinner.closes',
        'meal.reminder_minutes_before_close', 'guest.notice_days', 'laundry.opens', 'laundry.closes',
        'laundry.max_days_ahead', 'laundry.max_future_bookings'],
  'Meal deadlines, the meal reminder, guest notice, laundry hours and laundry limits are settings, not constants'
);

select is(
  private.meal_closes_at('2027-03-03', 'lunch', 'packed'),
  '2027-03-02 20:00+11'::timestamptz,
  'Packed lunch closes at 8pm the night before'
);

select is(
  private.meal_closes_at('2027-03-03', 'dinner', 'late'),
  '2027-03-03 09:00+11'::timestamptz,
  'Late dinner closes with dinner, at 9am on the day'
);

select is(
  private.meal_closes_at('2027-04-04', 'breakfast'),
  '2027-04-03 20:00+11'::timestamptz,
  'Breakfast on the day daylight saving ends closes at 8pm daylight time the night before'
);

select is(
  private.meal_closes_at('2027-04-05', 'breakfast'),
  '2027-04-04 20:00+10'::timestamptz,
  'Breakfast the day after daylight saving ends closes at 8pm standard time'
);

select is(
  private.meal_closes_at('2027-10-03', 'lunch'),
  '2027-10-03 09:00+11'::timestamptz,
  'Lunch on the day daylight saving starts closes at 9am daylight time'
);

update public.settings set value = '{"days_before": 0, "at": "10:30"}' where key = 'meal.lunch.closes';
select is(
  private.meal_closes_at('2027-03-03', 'lunch'),
  '2027-03-03 10:30+11'::timestamptz,
  'Changing the lunch deadline in settings moves it, with no code change'
);

-- ---- guests and dietary labels -------------------------------------------------

select is_empty(
  $$ select column_name::text from information_schema.columns
     where table_schema = 'public' and table_name = 'person_diets' and column_name not in ('person_id', 'diet') $$,
  'A dietary record holds the code only, never a reason'
);

select enum_has_labels('public', 'diet_code', array['gluten_free', 'no_beef', 'no_meat', 'no_pork', 'halal'],
  'Dietary codes are a closed list, so nobody can type a medical reason into one');

select throws_ok(
  $$ insert into public.guest_meals (request_id, host_person_id, on_date, meal, guests)
     values (gen_random_uuid(), '00000000-0000-4000-8000-000000000001', '2027-03-03', 'dinner', 1) $$,
  '23503', null,
  'A guest meal always comes with its request to housekeeping'
);

select * from finish();
rollback;
