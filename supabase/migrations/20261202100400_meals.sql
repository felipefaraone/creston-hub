-- M1 step 2, migration 5 of 6: meals.
--
-- How a resident's mark for one meal on one day is decided (doc 13):
--   1. a per day override, if one exists (eating with a variant, or explicitly not eating);
--   2. otherwise her usual week, in the version that applied to that meal;
--   3. otherwise nothing, which means not eating (003 §2).
--
-- S3: a usual week change never rewrites a meal that has already closed. Each change is a new
-- version with a stored start point (first date and meal it applies to). The point is worked
-- out when the change is saved (step 3), so a later change to the deadline settings cannot move
-- it either. No snapshot job is needed.
--
-- Absences (away date ranges) are written as not eating overrides for the meals still open
-- in the range, linked back to the absence. Closed meals inside the range are untouched, so
-- they stay counted (003 §2). The expansion itself is step 3 logic.

-- ---------------------------------------------------------------------------
-- Usual week
-- ---------------------------------------------------------------------------

create table public.meal_patterns (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.people (id) on delete cascade,
  applies_from_date date not null,
  applies_from_meal public.meal_kind not null,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (person_id, applies_from_date, applies_from_meal)
);

comment on table public.meal_patterns is
  'One row per version of a resident''s usual week. The version with the latest start point not after a given meal applies to it. A version with no slots means not eating at all that week.';

create table public.meal_pattern_slots (
  pattern_id uuid not null references public.meal_patterns (id) on delete cascade,
  -- ISO weekday: 1 Monday to 7 Sunday.
  weekday smallint not null check (weekday between 1 and 7),
  meal public.meal_kind not null,
  variant public.meal_variant not null,
  primary key (pattern_id, weekday, meal),
  constraint meal_pattern_slots_variant_fits_meal check (
    variant = 'normal'
    or (meal = 'lunch' and variant = 'packed')
    or (meal = 'dinner' and variant = 'late')
  )
);

-- ---------------------------------------------------------------------------
-- Away
-- ---------------------------------------------------------------------------

create table public.absences (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.people (id) on delete cascade,
  starts_on date not null,
  ends_on date not null,
  created_at timestamptz not null default now(),
  constraint absences_dates_in_order check (ends_on >= starts_on),
  constraint absences_do_not_overlap exclude using gist (
    person_id with =,
    daterange(starts_on, ends_on, '[]') with &&
  )
);

-- ---------------------------------------------------------------------------
-- Per day marks
-- ---------------------------------------------------------------------------

create table public.meal_overrides (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.people (id) on delete cascade,
  on_date date not null,
  meal public.meal_kind not null,
  eating boolean not null,
  variant public.meal_variant,
  -- Set when the override was written by an away range.
  absence_id uuid references public.absences (id) on delete set null,
  -- Who changed it. When this is housekeeping, the resident is told (003 §2).
  changed_by uuid default auth.uid(),
  changed_at timestamptz not null default now(),
  constraint meal_overrides_one_mark_per_meal unique (person_id, on_date, meal),
  constraint meal_overrides_variant_only_when_eating check (eating = (variant is not null)),
  constraint meal_overrides_variant_fits_meal check (
    variant is null
    or variant = 'normal'
    or (meal = 'lunch' and variant = 'packed')
    or (meal = 'dinner' and variant = 'late')
  )
);

create index meal_overrides_by_day on public.meal_overrides (on_date, meal);

-- ---------------------------------------------------------------------------
-- Dietary labels (S2). Health information under the Privacy Act.
-- A short label for the kitchen only, such as "Gluten free". The reason is never stored.
-- Readable by the resident herself, the cook, housekeeping and admin only (step 3).
-- Doc 19, the collection notice, must say so.
-- ---------------------------------------------------------------------------

create table public.person_diets (
  person_id uuid not null references public.people (id) on delete cascade,
  label text not null check (length(trim(label)) between 1 and 40),
  primary key (person_id, label)
);

comment on table public.person_diets is
  'Kitchen label only. Never a reason, medical or religious. Not visible to other residents.';

-- ---------------------------------------------------------------------------
-- Guests (S4). Structured so confirmed guests reach the kitchen count.
-- No amount, price or payment columns: payments are out of scope (hard boundary 2).
-- ---------------------------------------------------------------------------

create table public.guest_meals (
  id uuid primary key default gen_random_uuid(),
  -- The guest request thread with housekeeping.
  request_id uuid not null unique references public.requests (id) on delete cascade,
  host_person_id uuid not null references public.people (id) on delete cascade,
  on_date date not null,
  meal public.meal_kind not null,
  guests smallint not null check (guests between 1 and 20),
  status public.guest_status not null default 'requested',
  created_at timestamptz not null default now()
);

create index guest_meals_by_day on public.guest_meals (on_date, meal);

-- ---------------------------------------------------------------------------
-- Deadline settings (003 §2). All [A] until B1 is answered by the kitchen; admin edits them.
-- days_before: 0 means the same day, 1 means the night before.
-- ---------------------------------------------------------------------------

insert into public.settings (key, value, description) values
  ('meal.breakfast.closes', '{"days_before": 1, "at": "20:00"}',
   'Breakfast marks close the night before at this time. Assumption until the kitchen confirms (B1).'),
  ('meal.packed_lunch.closes', '{"days_before": 1, "at": "20:00"}',
   'Packed lunch marks close the night before at this time. Assumption until the kitchen confirms (B1).'),
  ('meal.lunch.closes', '{"days_before": 0, "at": "09:00"}',
   'Lunch marks close on the day at this time. Assumption until the kitchen confirms (B1).'),
  ('meal.dinner.closes', '{"days_before": 0, "at": "09:00"}',
   'Dinner and late dinner marks close on the day at this time. Assumption until the kitchen confirms (B1).'),
  ('meal.reminder_minutes_before_close', '30',
   'Minutes before a meal closes that residents who have not marked it get a reminder.'),
  ('guest.notice_days', '1',
   'How many days ahead a guest meal must be asked for.');

-- ---------------------------------------------------------------------------
-- When a meal closes, read from settings, in college local time.
-- Daylight saving is handled by the time zone, not by arithmetic.
-- Step 3 uses this to block late marks; the fresh session review covers it.
-- ---------------------------------------------------------------------------

create function private.meal_closes_at(
  on_date date,
  meal public.meal_kind,
  variant public.meal_variant default 'normal'
) returns timestamptz
language sql
stable
set search_path = ''
as $$
  select ((on_date - (s.value ->> 'days_before')::int) + (s.value ->> 'at')::time)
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
-- Resolved marks for one day: every active person who is eating, with the variant.
-- Guests are counted separately from guest_meals.
-- ---------------------------------------------------------------------------

create function private.meal_marks_on(on_day date)
returns table (person_id uuid, meal public.meal_kind, variant public.meal_variant)
language sql
stable
set search_path = ''
as $$
  with meals as (
    select m.meal from unnest(enum_range(null::public.meal_kind)) as m (meal)
  ),
  version_for_meal as (
    select distinct on (p.person_id, meals.meal) p.person_id, meals.meal, p.id as pattern_id
    from public.meal_patterns p
    cross join meals
    where (p.applies_from_date, p.applies_from_meal) <= (on_day, meals.meal)
    order by p.person_id, meals.meal, p.applies_from_date desc, p.applies_from_meal desc
  ),
  resolved as (
    select
      person.id as person_id,
      meals.meal,
      case
        when o.id is not null then o.variant
        else s.variant
      end as variant
    from public.people person
    cross join meals
    left join public.meal_overrides o
      on o.person_id = person.id and o.on_date = on_day and o.meal = meals.meal
    left join version_for_meal v
      on v.person_id = person.id and v.meal = meals.meal
    left join public.meal_pattern_slots s
      on s.pattern_id = v.pattern_id
     and s.weekday = extract(isodow from on_day)::smallint
     and s.meal = meals.meal
    where person.active
  )
  select person_id, meal, variant from resolved where variant is not null;
$$;

alter table public.meal_patterns enable row level security;
alter table public.meal_pattern_slots enable row level security;
alter table public.absences enable row level security;
alter table public.meal_overrides enable row level security;
alter table public.person_diets enable row level security;
alter table public.guest_meals enable row level security;
