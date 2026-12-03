-- Scheduled jobs (M1 step 6): the timer, who a job may reach, and the meal reminder.
-- Dates are in 2027. Wednesday 3 March 2027 is summer time in Sydney (+11); Wednesday 2 June 2027
-- is winter time (+10). Lunch and dinner close at 9am on the day, breakfast at 8pm the night
-- before, reminder 30 minutes before (the settings as seeded). All rows are invented.
begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

insert into auth.users (id) values
  ('70000000-0000-4000-8000-00000000000a'), ('70000000-0000-4000-8000-00000000000b'),
  ('70000000-0000-4000-8000-00000000000c'), ('70000000-0000-4000-8000-00000000000d'),
  ('70000000-0000-4000-8000-00000000000e'), ('70000000-0000-4000-8000-00000000000f'),
  ('70000000-0000-4000-8000-000000000010'), ('70000000-0000-4000-8000-000000000011'),
  ('70000000-0000-4000-8000-000000000012');

insert into public.people (id, full_name, active, deactivated_at) values
  ('60000000-0000-4000-8000-00000000000a', 'Test Nothing Marked', true, null),
  ('60000000-0000-4000-8000-00000000000b', 'Test Lunch Marked', true, null),
  ('60000000-0000-4000-8000-00000000000c', 'Test Usual Week', true, null),
  ('60000000-0000-4000-8000-00000000000d', 'Test Away', true, null),
  ('60000000-0000-4000-8000-00000000000e', 'Test Left', false, now()),
  ('60000000-0000-4000-8000-00000000000f', 'Test Housekeeping', true, null),
  ('60000000-0000-4000-8000-000000000010', 'Test Usual Week From Thursday', true, null);

insert into public.accounts (id, kind, person_id) values
  ('70000000-0000-4000-8000-00000000000a', 'resident', '60000000-0000-4000-8000-00000000000a'),
  ('70000000-0000-4000-8000-00000000000b', 'resident', '60000000-0000-4000-8000-00000000000b'),
  ('70000000-0000-4000-8000-00000000000c', 'resident', '60000000-0000-4000-8000-00000000000c'),
  ('70000000-0000-4000-8000-00000000000d', 'resident', '60000000-0000-4000-8000-00000000000d'),
  ('70000000-0000-4000-8000-00000000000e', 'resident', '60000000-0000-4000-8000-00000000000e'),
  ('70000000-0000-4000-8000-00000000000f', 'housekeeping', '60000000-0000-4000-8000-00000000000f'),
  ('70000000-0000-4000-8000-000000000010', 'resident', '60000000-0000-4000-8000-000000000010'),
  ('70000000-0000-4000-8000-000000000011', 'committee', null);

-- B marked lunch only. D is away: her away period wrote "not eating" for both meals.
insert into public.meal_overrides (person_id, on_date, meal, eating, variant) values
  ('60000000-0000-4000-8000-00000000000b', '2027-03-03', 'lunch', true, 'normal'),
  ('60000000-0000-4000-8000-00000000000d', '2027-03-03', 'lunch', false, null),
  ('60000000-0000-4000-8000-00000000000d', '2027-03-03', 'dinner', false, null);

-- C has a usual week in force (empty: she never eats in). G's usual week starts on Thursday.
insert into public.meal_patterns (person_id, applies_from_date, applies_from_meal) values
  ('60000000-0000-4000-8000-00000000000c', '2027-03-01', 'breakfast'),
  ('60000000-0000-4000-8000-000000000010', '2027-03-04', 'breakfast');

create temporary table reminder_runs (label text, queued int);

-- ---- the timer ----------------------------------------------------------------

select is(
  (select schedule from cron.job where jobname = 'meal-reminders'),
  '*/5 * * * *',
  'The meal reminder runs every 5 minutes'
);

select ok(
  not has_function_privilege('authenticated', 'private.queue_meal_reminders(timestamptz)', 'EXECUTE')
  and not has_function_privilege('anon', 'private.queue_meal_reminders(timestamptz)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'private.reachable_accounts()', 'EXECUTE'),
  'Nobody can run a job from the browser'
);

-- ---- who a job may reach ------------------------------------------------------

select ok(
  not exists (select 1 from private.reachable_accounts() where account_id = '70000000-0000-4000-8000-00000000000e')
  and exists (select 1 from private.reachable_accounts() where account_id = '70000000-0000-4000-8000-000000000011')
  and exists (select 1 from private.reachable_accounts() where account_id = '70000000-0000-4000-8000-00000000000a'),
  'Jobs reach active members and the committee login, never someone who has left'
);

-- ---- the meal reminder --------------------------------------------------------

select is(
  private.queue_meal_reminders('2027-03-03 08:29+11'),
  0,
  'Nothing is queued before the 30 minutes before lunch and dinner close'
);

insert into reminder_runs values ('first', private.queue_meal_reminders('2027-03-03 08:35+11'));

select set_eq(
  $$ select account_id from public.notifications where kind = 'meal_reminder' $$,
  array[
    '70000000-0000-4000-8000-00000000000a'::uuid,
    '70000000-0000-4000-8000-00000000000b',
    '70000000-0000-4000-8000-000000000010'
  ],
  'Only residents still in the house with a meal unmarked are reminded: not staff, not the committee, not someone who has left'
);

select is(
  (select title from public.notifications where account_id = '70000000-0000-4000-8000-00000000000a'),
  'Lunch and dinner close at 9am',
  'Meals closing at the same moment share one reminder'
);

select is(
  (select title from public.notifications where account_id = '70000000-0000-4000-8000-00000000000b'),
  'Dinner closes at 9am',
  'A meal she already marked is left out of her reminder'
);

select is_empty(
  $$ select 1 from public.notifications where account_id = '70000000-0000-4000-8000-00000000000c' $$,
  'A usual week in force counts as marked, even an empty one'
);

select is_empty(
  $$ select 1 from public.notifications where account_id = '70000000-0000-4000-8000-00000000000d' $$,
  'A resident who is away is not reminded'
);

select ok(
  exists (select 1 from public.notifications where account_id = '70000000-0000-4000-8000-000000000010'),
  'A usual week that starts later does not count yet'
);

select ok(
  (select bool_and(body = 'Nothing marked means not eating.' and link_path = '/meals' and read_at is null and pushed_at is null)
   from public.notifications where kind = 'meal_reminder'),
  'The reminder says what happens and opens Meals'
);

select is(
  private.queue_meal_reminders('2027-03-03 08:50+11'),
  0,
  'The same reminder is never queued twice'
);

-- H arrives after the reminder went out, and the meal then closes.
insert into public.people (id, full_name) values ('60000000-0000-4000-8000-000000000011', 'Test Late Arrival Two');
insert into public.accounts (id, kind, person_id)
  values ('70000000-0000-4000-8000-000000000012', 'resident', '60000000-0000-4000-8000-000000000011');

select is(
  private.queue_meal_reminders('2027-03-03 09:00+11'),
  0,
  'Once a meal has closed, nobody is reminded about it'
);

insert into reminder_runs values ('breakfast', private.queue_meal_reminders('2027-03-03 19:35+11'));

select results_eq(
  $$ select title from public.notifications
     where account_id = '70000000-0000-4000-8000-00000000000a' and dedup_key like 'meal_reminder:2027-03-04:%' $$,
  array['Breakfast tomorrow closes at 8pm'],
  'Breakfast is reminded the evening before, by its own deadline'
);

select is(
  private.queue_meal_reminders('2027-06-02 07:35+10'),
  0,
  'In winter time, 8:35 summer time is not yet 30 minutes before close'
);

insert into reminder_runs values ('winter', private.queue_meal_reminders('2027-06-02 08:35+10'));

select results_eq(
  $$ select title from public.notifications
     where account_id = '70000000-0000-4000-8000-00000000000a' and dedup_key like 'meal_reminder:2027-06-02:%' $$,
  array['Lunch and dinner close at 9am'],
  'Reminders follow Sydney time through daylight saving'
);

update public.settings set value = '60' where key = 'meal.reminder_minutes_before_close';
insert into reminder_runs values ('an hour before', private.queue_meal_reminders('2027-06-03 08:05+10'));

select ok(
  exists (select 1 from public.notifications
          where account_id = '70000000-0000-4000-8000-00000000000a' and dedup_key like 'meal_reminder:2027-06-03:%'),
  'The reminder follows the minutes in the settings'
);

delete from public.settings where key = 'college.timezone';

select is(
  private.queue_meal_reminders('2027-06-04 08:35+10'),
  0,
  'Without the college time zone setting, nobody is reminded'
);

select * from finish();
rollback;
