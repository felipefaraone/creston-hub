-- Scheduled jobs (M1 step 6): the timers, who a job may reach, and the meal reminder.
-- Dates are in 2027. Wednesday 3 March 2027 is summer time in Sydney (+11); June 2027 is winter
-- time (+10); 2, 9, 16 and 23 June are Wednesdays. Seeded settings: lunch and dinner close at 9am
-- on the day, breakfast and packed lunch at 8pm the night before, reminder 30 minutes before.
-- Reminder keys are the closing moment in UTC. All rows are invented.
begin;
create extension if not exists pgtap with schema extensions;
select plan(29);

insert into auth.users (id) values
  ('70000000-0000-4000-8000-00000000000a'), ('70000000-0000-4000-8000-00000000000b'),
  ('70000000-0000-4000-8000-00000000000c'), ('70000000-0000-4000-8000-00000000000d'),
  ('70000000-0000-4000-8000-00000000000e'), ('70000000-0000-4000-8000-00000000000f'),
  ('70000000-0000-4000-8000-000000000010'), ('70000000-0000-4000-8000-000000000011'),
  ('70000000-0000-4000-8000-000000000012'), ('70000000-0000-4000-8000-000000000013');

-- A nothing marked. B lunch marked. C usual week in force. D away. E has left. F housekeeping.
-- G usual week from Thursday. I usual week from Wednesday dinner. Committee login. H arrives later.
insert into public.people (id, full_name, active, deactivated_at) values
  ('60000000-0000-4000-8000-00000000000a', 'Test Nothing Marked', true, null),
  ('60000000-0000-4000-8000-00000000000b', 'Test Lunch Marked', true, null),
  ('60000000-0000-4000-8000-00000000000c', 'Test Usual Week', true, null),
  ('60000000-0000-4000-8000-00000000000d', 'Test Away', true, null),
  ('60000000-0000-4000-8000-00000000000e', 'Test Left', false, now()),
  ('60000000-0000-4000-8000-00000000000f', 'Test Housekeeping', true, null),
  ('60000000-0000-4000-8000-000000000010', 'Test Usual Week From Thursday', true, null),
  ('60000000-0000-4000-8000-000000000013', 'Test Usual Week From Dinner', true, null);

insert into public.accounts (id, kind, person_id) values
  ('70000000-0000-4000-8000-00000000000a', 'resident', '60000000-0000-4000-8000-00000000000a'),
  ('70000000-0000-4000-8000-00000000000b', 'resident', '60000000-0000-4000-8000-00000000000b'),
  ('70000000-0000-4000-8000-00000000000c', 'resident', '60000000-0000-4000-8000-00000000000c'),
  ('70000000-0000-4000-8000-00000000000d', 'resident', '60000000-0000-4000-8000-00000000000d'),
  ('70000000-0000-4000-8000-00000000000e', 'resident', '60000000-0000-4000-8000-00000000000e'),
  ('70000000-0000-4000-8000-00000000000f', 'housekeeping', '60000000-0000-4000-8000-00000000000f'),
  ('70000000-0000-4000-8000-000000000010', 'resident', '60000000-0000-4000-8000-000000000010'),
  ('70000000-0000-4000-8000-000000000013', 'resident', '60000000-0000-4000-8000-000000000013'),
  ('70000000-0000-4000-8000-000000000011', 'committee', null);

-- D's away period wrote "not eating" for both meals (as set_away does for open meals).
insert into public.meal_overrides (person_id, on_date, meal, eating, variant) values
  ('60000000-0000-4000-8000-00000000000b', '2027-03-03', 'lunch', true, 'normal'),
  ('60000000-0000-4000-8000-00000000000d', '2027-03-03', 'lunch', false, null),
  ('60000000-0000-4000-8000-00000000000d', '2027-03-03', 'dinner', false, null);

insert into public.meal_patterns (person_id, applies_from_date, applies_from_meal) values
  ('60000000-0000-4000-8000-00000000000c', '2027-03-01', 'breakfast'),
  ('60000000-0000-4000-8000-000000000010', '2027-03-04', 'breakfast'),
  ('60000000-0000-4000-8000-000000000013', '2027-03-03', 'dinner');

create temporary table runs (label text primary key, queued int);

create function pg_temp.title_of(account text, key text) returns text language sql as $$
  select title from public.notifications where account_id = account::uuid and dedup_key = key
$$;

-- ---- the timers and who may run them ------------------------------------------

select results_eq(
  $$ select schedule, command, active, username::text from cron.job where jobname = 'meal-reminders' $$,
  $$ values ('* * * * *'::text, 'select private.queue_meal_reminders()'::text, true, 'postgres'::text) $$,
  'The meal reminder runs every minute, as the database owner'
);

select results_eq(
  $$ select count(*)::int from cron.job where jobname = 'job-history-cleanup' and active $$,
  array[1],
  'Job run history is cleaned up every day'
);

select ok(
  not has_function_privilege('authenticated', 'private.queue_meal_reminders(timestamptz)', 'EXECUTE')
  and not has_function_privilege('anon', 'private.queue_meal_reminders(timestamptz)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'private.reachable_accounts()', 'EXECUTE')
  and not has_schema_privilege('anon', 'cron', 'USAGE')
  and not has_schema_privilege('authenticated', 'cron', 'USAGE'),
  'Nobody can run or see a job from the browser'
);

-- ---- who a job may reach ------------------------------------------------------

select ok(
  not exists (select 1 from private.reachable_accounts() where account_id = '70000000-0000-4000-8000-00000000000e')
  and exists (select 1 from private.reachable_accounts() where account_id = '70000000-0000-4000-8000-000000000011')
  and exists (select 1 from private.reachable_accounts() where account_id = '70000000-0000-4000-8000-00000000000a'),
  'Jobs reach active members and the committee login, never someone who has left'
);

-- ---- lunch and dinner on Wednesday 3 March (close 22:00 UTC on 2 March) -----------

select is(
  private.queue_meal_reminders('2027-03-03 08:29+11'),
  0,
  'Nothing is queued before the 30 minutes before lunch and dinner close'
);

insert into runs values ('first', private.queue_meal_reminders('2027-03-03 08:35+11'));

select is((select queued from runs where label = 'first'), 4, 'The first run queues four reminders');

select set_eq(
  $$ select account_id from public.notifications where kind = 'meal_reminder' $$,
  array[
    '70000000-0000-4000-8000-00000000000a'::uuid,
    '70000000-0000-4000-8000-00000000000b',
    '70000000-0000-4000-8000-000000000010',
    '70000000-0000-4000-8000-000000000013'
  ],
  'Only residents still in the house with a meal unmarked are reminded: not staff, not the committee, not someone who has left'
);

select is(
  pg_temp.title_of('70000000-0000-4000-8000-00000000000a', 'meal_reminder:2027-03-02T22:00Z'),
  'Lunch and dinner close at 9am',
  'Meals closing at the same moment share one reminder'
);

select is(
  pg_temp.title_of('70000000-0000-4000-8000-00000000000b', 'meal_reminder:2027-03-02T22:00Z'),
  'Dinner closes at 9am',
  'A meal she already marked is left out of her reminder'
);

select is(
  pg_temp.title_of('70000000-0000-4000-8000-000000000013', 'meal_reminder:2027-03-02T22:00Z'),
  'Lunch closes at 9am',
  'A usual week that starts at dinner counts for dinner, not for lunch the same day'
);

select is(
  pg_temp.title_of('70000000-0000-4000-8000-000000000010', 'meal_reminder:2027-03-02T22:00Z'),
  'Lunch and dinner close at 9am',
  'A usual week that starts on a later day does not count yet'
);

select is_empty(
  $$ select 1 from public.notifications where account_id = '70000000-0000-4000-8000-00000000000c' $$,
  'A usual week in force counts as marked, even an empty one'
);

select is_empty(
  $$ select 1 from public.notifications where account_id = '70000000-0000-4000-8000-00000000000d' $$,
  'A resident whose away period marked her meals is not reminded'
);

select ok(
  (select bool_and(body = 'Nothing marked means not eating.' and link_path = '/meals' and read_at is null and pushed_at is null)
   from public.notifications where kind = 'meal_reminder'),
  'The reminder says what happens and opens Meals'
);

select is(
  private.queue_meal_reminders('2027-03-03 08:50+11'),
  0,
  'A later run in the same window queues nothing new'
);

select is(
  (select count(*)::int from public.notifications where kind = 'meal_reminder'),
  4,
  'Each resident has exactly one reminder for that moment'
);

-- H arrives after the reminder went out, and the meals then close.
insert into public.people (id, full_name) values ('60000000-0000-4000-8000-000000000011', 'Test Late Arrival');
insert into public.accounts (id, kind, person_id)
  values ('70000000-0000-4000-8000-000000000012', 'resident', '60000000-0000-4000-8000-000000000011');

select is(
  private.queue_meal_reminders('2027-03-03 09:00+11'),
  0,
  'Once a meal has closed, nobody is reminded about it'
);

-- ---- breakfast on Thursday 4 March, the evening before (closes 09:00 UTC on 3 March) ----

insert into runs values ('breakfast', private.queue_meal_reminders('2027-03-03 19:35+11'));

select is(
  (select queued from runs where label = 'breakfast'),
  4,
  'The breakfast run reminds the four residents without a breakfast answer'
);

select is(
  pg_temp.title_of('70000000-0000-4000-8000-00000000000a', 'meal_reminder:2027-03-03T09:00Z'),
  'Breakfast tomorrow closes at 8pm',
  'Breakfast is reminded the evening before; packed lunch closing then does not join it'
);

-- ---- winter time ------------------------------------------------------------------

select is(
  private.queue_meal_reminders('2027-06-02 07:35+10'),
  0,
  'In winter time, 8:35 summer time is not yet 30 minutes before close'
);

insert into runs values ('run 1', private.queue_meal_reminders('2027-06-02 08:35+10'));

select is(
  pg_temp.title_of('70000000-0000-4000-8000-00000000000a', 'meal_reminder:2027-06-01T23:00Z'),
  'Lunch and dinner close at 9am',
  'Reminders follow Sydney time through daylight saving'
);

-- ---- settings: lead time, deadlines on other days, odd times ------------------------

update public.settings set value = '60' where key = 'meal.reminder_minutes_before_close';
insert into runs values ('run 2', private.queue_meal_reminders('2027-06-03 08:05+10'));

select ok(
  pg_temp.title_of('70000000-0000-4000-8000-00000000000a', 'meal_reminder:2027-06-02T23:00Z') is not null,
  'The reminder follows the minutes in the settings'
);

update public.settings set value = '30' where key = 'meal.reminder_minutes_before_close';

-- The kitchen moves dinner to 2pm on the day and breakfast to 2pm the day before.
update public.settings set value = '{"days_before": 0, "at": "14:00"}' where key = 'meal.dinner.closes';
update public.settings set value = '{"days_before": 1, "at": "14:00"}' where key = 'meal.breakfast.closes';
insert into runs values ('run 3', private.queue_meal_reminders('2027-06-09 13:35+10'));

select is(
  pg_temp.title_of('70000000-0000-4000-8000-00000000000a', 'meal_reminder:2027-06-09T04:00Z'),
  'Dinner and breakfast tomorrow close at 2pm',
  'Meals on different days that close at the same moment share one reminder'
);

-- Lunch now closes a week ahead, at 8:45am, and packed lunch a week ahead at 8am.
update public.settings set value = '{"days_before": 7, "at": "08:45"}' where key = 'meal.lunch.closes';
update public.settings set value = '{"days_before": 7, "at": "08:00"}' where key = 'meal.packed_lunch.closes';
insert into runs values ('run 4', private.queue_meal_reminders('2027-06-16 08:20+10'));

select is(
  pg_temp.title_of('70000000-0000-4000-8000-00000000000a', 'meal_reminder:2027-06-15T22:45Z'),
  'Lunch on Wednesday 23 June closes at 8:45am',
  'A meal more than a day away is named by its date, and minutes are shown'
);

-- Breakfast closes at midnight the night before. Friday's breakfast closes as Wednesday ends.
update public.settings set value = '{"days_before": 1, "at": "00:00"}' where key = 'meal.breakfast.closes';
insert into runs values ('run 5', private.queue_meal_reminders('2027-06-16 23:45+10'));

select is(
  pg_temp.title_of('70000000-0000-4000-8000-00000000000a', 'meal_reminder:2027-06-16T14:00Z'),
  'Breakfast on Friday 18 June closes at midnight',
  'Day words count from when she reads it, and midnight is said as midnight'
);

-- ---- settings fail closed -------------------------------------------------------------

-- A deadline written as 1.0 passes the settings check and must still work.
update public.settings set value = '{"days_before": 1.0, "at": "20:00"}' where key = 'meal.breakfast.closes';

select is(
  private.meal_closes_at('2027-06-22', 'breakfast'),
  '2027-06-21 20:00+10'::timestamptz,
  'A deadline stored as 1.0 days before is read as 1'
);

-- Without the lunch deadline, packed lunch still closes the night before, but lunch is not
-- reminded then: a reminder at the wrong moment is worse than none.
update public.settings set value = '{"days_before": 0, "at": "09:00"}' where key = 'meal.dinner.closes';
update public.settings set value = '{"days_before": 1, "at": "20:00"}' where key = 'meal.packed_lunch.closes';
delete from public.settings where key = 'meal.lunch.closes';
insert into runs values ('run 6', private.queue_meal_reminders('2027-06-21 19:35+10'));

select results_eq(
  $$ select title from public.notifications
     where account_id = '70000000-0000-4000-8000-00000000000a' and dedup_key = 'meal_reminder:2027-06-21T10:00Z' $$,
  array['Breakfast tomorrow closes at 8pm'],
  'A meal with a missing deadline gets no reminder, never an earlier one'
);

delete from public.settings where key = 'meal.reminder_minutes_before_close';

select is(
  private.queue_meal_reminders('2027-06-23 08:35+10'),
  0,
  'Without the reminder minutes setting, nobody is reminded'
);

insert into public.settings (key, value, description)
  values ('meal.reminder_minutes_before_close', '30', 'Test');
delete from public.settings where key = 'college.timezone';

select is(
  private.queue_meal_reminders('2027-06-23 08:35+10'),
  0,
  'Without the college time zone, nobody is reminded'
);

select * from finish();
rollback;
