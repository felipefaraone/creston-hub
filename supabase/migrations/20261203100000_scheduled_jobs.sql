-- M1 step 6: scheduled jobs (3 December 2026). Change record 005.
--
-- J2. Jobs that only touch the database run inside Postgres on a timer (pg_cron). No secret key,
--     no network, tested in CI like every rule. Edge Functions only for jobs that must reach the
--     internet (the committee calendar pull in M4, push sending in M5).
-- J1. No notice expiry job: the reading rule already hides a notice the moment it expires.
-- J3. No WhatsApp digest job: WhatsApp lets an app post only to groups of 8 or fewer that the app
--     created. The digest becomes a share button for the office in M5.
-- J5. The meal reminder, below. Fixes from the fresh review of 3 December are marked (R1) to (R10).

create extension if not exists pg_cron with schema pg_catalog;
grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;

-- ---------------------------------------------------------------------------
-- Who a job may reach. The one place every scheduled job picks its recipients, so a person who
-- has left is never reminded, notified or pushed to, even while her login still exists.
-- Deactivation is the only "has left" signal; stay dates are not used, exactly as the kitchen
-- count (private.meal_marks_on) does not use them (R6, decided 3 Dec [A]).
-- ---------------------------------------------------------------------------

create function private.reachable_accounts()
returns table (account_id uuid, kind public.account_kind, person_id uuid)
language sql
stable
set search_path = ''
as $$
  select a.id, a.kind, a.person_id
  from public.accounts a
  left join public.people p on p.id = a.person_id
  where a.kind = 'committee' or coalesce(p.active, false);
$$;

-- ---------------------------------------------------------------------------
-- A job never sends the same notification twice: each one carries a key, unique per account.
-- The reader cannot change it (notifications_guard allows read_at only).
-- ---------------------------------------------------------------------------

alter table public.notifications add column dedup_key text;

create unique index notifications_once on public.notifications (account_id, dedup_key)
  where dedup_key is not null;

comment on column public.notifications.dedup_key is
  'Set by scheduled jobs so the same reminder is never queued twice for one account.';

-- ---------------------------------------------------------------------------
-- Deadlines stored as 1.0 instead of 1 pass the settings check; read them as numbers first so
-- one such value cannot break every meal (R4). Otherwise unchanged from step 2.
-- ---------------------------------------------------------------------------

create or replace function private.meal_closes_at(
  on_date date,
  meal public.meal_kind,
  variant public.meal_variant default 'normal'
) returns timestamptz
language sql
stable
set search_path = ''
as $$
  select ((on_date - (s.value ->> 'days_before')::numeric::int) + (s.value ->> 'at')::time)
         at time zone (select tz.value #>> '{}' from public.settings tz where tz.key = 'college.timezone')
  from public.settings s
  where s.key = case
    when meal = 'breakfast' then 'meal.breakfast.closes'
    when meal = 'lunch' and variant = 'packed' then 'meal.packed_lunch.closes'
    when meal = 'lunch' then 'meal.lunch.closes'
    else 'meal.dinner.closes'
  end;
$$;

-- ---------------------------------------------------------------------------
-- Meal reminder (003 §2, J5). Shortly before a meal closes, a resident who has not marked it is
-- reminded once. "Not marked" means no mark for that meal on that day and no usual week in force:
-- a usual week is a standing answer, and reminding her daily about meals she always skips would
-- teach her to ignore the app (principle 3). Away periods write marks, so she is not reminded.
--
-- A meal closes when its last choice closes (lunch at the lunch deadline, not the earlier packed
-- lunch one). If any deadline of a meal is missing, that meal gets no reminder at all: settings
-- fail closed, and a reminder at the wrong moment is worse than none (R3).
-- Everything closing at the same moment shares one reminder, whatever day the meals are on (R1).
-- Push delivery arrives in M5; until then the reminder waits in her notifications.
-- ---------------------------------------------------------------------------

-- "a", "a and b", "a, b and c".
create function private.join_words(words text[])
returns text
language sql
immutable
set search_path = ''
as $$
  select case coalesce(cardinality(words), 0)
    when 0 then ''
    when 1 then words[1]
    else array_to_string(words[1:cardinality(words) - 1], ', ') || ' and ' || words[cardinality(words)]
  end;
$$;

-- "Lunch and dinner close at 9am", "Breakfast tomorrow closes at 8pm",
-- "Dinner and breakfast tomorrow close at 2pm", "Lunch on Wednesday 10 March closes at 8:45am".
-- Day words are relative to when she reads it, not to the closing day (R2).
create function private.meal_reminder_title(
  on_dates date[],
  meals public.meal_kind[],
  closes_at timestamptz,
  at_time timestamptz,
  tz text
) returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  today date := (at_time at time zone tz)::date;
  local_close timestamp := closes_at at time zone tz;
  day_groups text[] := '{}';
  names text[];
  d date;
  title text;
begin
  for d in select distinct x from unnest(on_dates) as x order by x loop
    select array_agg(pair.m::text order by pair.m) into names
    from unnest(on_dates, meals) as pair (on_date, m)
    where pair.on_date = d;

    day_groups := day_groups || (
      private.join_words(names)
      || case
           when d = today then ''
           when d = today + 1 then ' tomorrow'
           else ' on ' || trim(to_char(d, 'Day')) || ' ' || to_char(d, 'FMDD') || ' ' || trim(to_char(d, 'Month'))
         end
    );
  end loop;

  title := private.join_words(day_groups);
  title := upper(left(title, 1)) || substr(title, 2)
    || case when cardinality(meals) = 1 then ' closes at ' else ' close at ' end
    || case
         when local_close::time = '00:00' then 'midnight'
         else to_char(local_close, 'FMHH12')
              || case when extract(minute from local_close) = 0 then '' else to_char(local_close, ':MI') end
              || to_char(local_close, 'am')
       end;
  return title;
end;
$$;

create function private.queue_meal_reminders(at_time timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  tz text := (select value #>> '{}' from public.settings where key = 'college.timezone');
  lead_setting jsonb := (select value from public.settings where key = 'meal.reminder_minutes_before_close');
  lead_time interval;
  today date;
  queued integer;
begin
  -- Settings fail closed: without a time zone or a reminder time, nobody is reminded.
  if tz is null or lead_setting is null or jsonb_typeof(lead_setting) <> 'number' then
    return 0;
  end if;
  lead_time := make_interval(mins => (lead_setting #>> '{}')::numeric::int);
  today := (at_time at time zone tz)::date;

  with choices as (
    -- Every choice of every meal of the coming days (deadlines can be up to 7 days before).
    select d::date as on_date, m.meal, private.meal_closes_at(d::date, m.meal, v.variant) as closes_at
    from generate_series(today, today + 8, interval '1 day') as d
    cross join unnest(enum_range(null::public.meal_kind)) as m (meal)
    cross join lateral (
      select 'normal'::public.meal_variant as variant
      union all
      select case m.meal when 'lunch' then 'packed'::public.meal_variant else 'late'::public.meal_variant end
      where m.meal in ('lunch', 'dinner')
    ) as v
  ),
  closing as (
    -- A meal closes when its last choice closes; a missing deadline means no reminder (R3).
    select c.on_date, c.meal, case when bool_and(c.closes_at is not null) then max(c.closes_at) end as closes_at
    from choices c
    group by c.on_date, c.meal
  ),
  due as (
    select c.on_date, c.meal, c.closes_at
    from closing c
    where c.closes_at is not null
      and at_time >= c.closes_at - lead_time
      and at_time < c.closes_at
  ),
  unmarked as (
    select r.account_id, due.on_date, due.meal, due.closes_at
    from due
    cross join private.reachable_accounts() r
    where r.kind = 'resident'
      and not exists (
        select 1 from public.meal_overrides o
        where o.person_id = r.person_id and o.on_date = due.on_date and o.meal = due.meal
      )
      and not exists (
        select 1 from public.meal_patterns p
        where p.person_id = r.person_id
          and (p.applies_from_date, p.applies_from_meal) <= (due.on_date, due.meal)
      )
  ),
  grouped as (
    select u.account_id, u.closes_at,
      array_agg(u.on_date order by u.on_date, u.meal) as on_dates,
      array_agg(u.meal order by u.on_date, u.meal) as meals
    from unmarked u
    group by u.account_id, u.closes_at
  )
  insert into public.notifications (account_id, kind, title, body, link_path, dedup_key)
  select
    g.account_id,
    'meal_reminder',
    private.meal_reminder_title(g.on_dates, g.meals, g.closes_at, at_time, tz),
    'Nothing marked means not eating.',
    '/meals',
    -- The closing moment in UTC: the same whatever the session's time zone or date style.
    'meal_reminder:' || to_char(g.closes_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI"Z"')
  from grouped g
  on conflict (account_id, dedup_key) where dedup_key is not null do nothing;

  get diagnostics queued = row_count;
  return queued;
end;
$$;

comment on function private.queue_meal_reminders(timestamptz) is
  'Queues meal reminders due at the given moment. Run every minute by pg_cron (job meal-reminders).';

-- Jobs only. Supabase's own defaults would let the browser call new functions; nothing here may be.
revoke all on function
  private.reachable_accounts(),
  private.join_words(text[]),
  private.meal_reminder_title(date[], public.meal_kind[], timestamptz, timestamptz, text),
  private.queue_meal_reminders(timestamptz)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- The timers. Every minute, so a missed run never loses a reminder even at the shortest lead the
-- settings allow (R5). Run history is kept two weeks (R10).
-- ---------------------------------------------------------------------------

select cron.schedule('meal-reminders', '* * * * *', $$select private.queue_meal_reminders()$$);

select cron.schedule('job-history-cleanup', '17 3 * * *',
  $$delete from cron.job_run_details where end_time < now() - interval '14 days'$$);
