-- M1 step 6: scheduled jobs (3 December 2026).
--
-- J2. Jobs that only touch the database run inside Postgres on a timer (pg_cron). No secret key,
--     no network, tested in CI like every rule. Edge Functions only for jobs that must reach the
--     internet (the committee calendar pull in M4, push sending in M5).
-- J1. No notice expiry job: the reading rule already hides a notice the moment it expires.
-- J3. No WhatsApp digest job: WhatsApp lets an app post only to groups of 8 or fewer that the app
--     created. The digest becomes a share button for the office in M5.
-- J5. The meal reminder, below.

create extension if not exists pg_cron with schema pg_catalog;
grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;

-- ---------------------------------------------------------------------------
-- Who a job may reach. The one place every scheduled job picks its recipients, so a person who
-- has left is never reminded, notified or pushed to, even while her login still exists.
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
-- Meal reminder (003 §2, J5). Shortly before a meal closes, a resident who has not marked it is
-- reminded once. "Not marked" means no mark for that meal on that day and no usual week in force:
-- a usual week is a standing answer, and reminding her daily about meals she always skips would
-- teach her to ignore the app (principle 3). Away periods write marks, so she is not reminded.
--
-- A meal closes when its last choice closes (lunch at the lunch deadline, not the earlier packed
-- lunch one). Meals closing at the same moment share one reminder: "Lunch and dinner close at 9am".
-- Push delivery arrives in M5; until then the reminder waits in her notifications.
-- ---------------------------------------------------------------------------

create function private.meal_reminder_title(meals public.meal_kind[], on_date date, closes_at timestamptz, tz text)
returns text
language sql
stable
set search_path = ''
as $$
  with parts as (
    select
      (closes_at at time zone tz) as local_close,
      array(select m::text from unnest(meals) as m) as names
  ),
  words as (
    select
      local_close,
      case cardinality(names)
        when 1 then names[1]
        when 2 then names[1] || ' and ' || names[2]
        else array_to_string(names[1:cardinality(names) - 1], ', ') || ' and ' || names[cardinality(names)]
      end as list,
      cardinality(names) as n
    from parts
  )
  select
    upper(left(list, 1)) || substr(list, 2)
    || case
         when on_date = local_close::date then ''
         when on_date = local_close::date + 1 then ' tomorrow'
         else ' on ' || trim(to_char(on_date, 'Day'))
       end
    || case when n = 1 then ' closes at ' else ' close at ' end
    || to_char(local_close, 'FMHH12')
    || case when extract(minute from local_close) = 0 then '' else to_char(local_close, ':MI') end
    || to_char(local_close, 'am')
  from words;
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
  lead_time := make_interval(mins => (lead_setting #>> '{}')::int);
  today := (at_time at time zone tz)::date;

  with closing as (
    -- Every meal of the coming days (deadlines can be up to 7 days before), with the moment its
    -- last choice closes. A missing deadline counts as closed, so it is simply not due.
    select d::date as on_date, m.meal,
      greatest(
        private.meal_closes_at(d::date, m.meal, 'normal'),
        case m.meal
          when 'lunch' then private.meal_closes_at(d::date, m.meal, 'packed')
          when 'dinner' then private.meal_closes_at(d::date, m.meal, 'late')
        end
      ) as closes_at
    from generate_series(today, today + 8, interval '1 day') as d
    cross join unnest(enum_range(null::public.meal_kind)) as m (meal)
  ),
  due as (
    select on_date, meal, closes_at
    from closing
    where closes_at is not null
      and at_time >= closes_at - lead_time
      and at_time < closes_at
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
    select account_id, on_date, closes_at, array_agg(meal order by meal) as meals
    from unmarked
    group by account_id, on_date, closes_at
  )
  insert into public.notifications (account_id, kind, title, body, link_path, dedup_key)
  select
    account_id,
    'meal_reminder',
    private.meal_reminder_title(meals, on_date, closes_at, tz),
    'Nothing marked means not eating.',
    '/meals',
    'meal_reminder:' || on_date || ':' || to_char(closes_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI"Z"')
  from grouped
  on conflict (account_id, dedup_key) where dedup_key is not null do nothing;

  get diagnostics queued = row_count;
  return queued;
end;
$$;

comment on function private.queue_meal_reminders(timestamptz) is
  'Queues meal reminders due at the given moment. Run every 5 minutes by pg_cron (job meal-reminders).';

-- Every 5 minutes. A missed run is caught by the next one: the reminder is due for the whole lead
-- time before the meal closes, and the key stops a second copy.
select cron.schedule('meal-reminders', '*/5 * * * *', $$select private.queue_meal_reminders()$$);

-- Jobs only. Supabase's own defaults would let the browser call new functions; nothing here may be.
revoke all on function
  private.reachable_accounts(),
  private.meal_reminder_title(public.meal_kind[], date, timestamptz, text),
  private.queue_meal_reminders(timestamptz)
  from public, anon, authenticated;
