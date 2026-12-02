-- M1 step 2, migration 3 of 6: duties.
--
-- Principle 1: one primitive. An assignment is one task, one person, one date.
-- Principle 2: exactly one accountable person per duty. A shared duty is several rows.
-- Chores are the exception by design (003 §3): one standing chore per resident per period,
-- with no date, so they are not assignments.

create table public.duty_types (
  id uuid primary key default gen_random_uuid(),
  key text not null unique check (key ~ '^[a-z][a-z_]*$'),
  name text not null,
  description text,
  instructions_md text,
  -- Who confirms a cover for this duty: the office (admin), or housekeeping for kitchen shifts.
  confirmed_by public.account_kind not null default 'admin'
    check (confirmed_by in ('admin', 'housekeeping')),
  sort smallint not null default 0
);

create table public.assignments (
  id uuid primary key default gen_random_uuid(),
  duty_type_id uuid not null references public.duty_types (id),
  person_id uuid not null references public.people (id) on delete cascade,
  on_date date not null,
  starts_at time,
  ends_at time,
  -- Cake duty: whose birthday the cake is for.
  about_person_id uuid references public.people (id) on delete cascade,
  -- Null while the roster is a draft. Residents only ever see published rows (step 3).
  published_at timestamptz,
  notes text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint assignments_times_in_order check (ends_at is null or starts_at is null or ends_at > starts_at),
  constraint assignments_no_duplicate unique nulls not distinct (duty_type_id, person_id, on_date, starts_at)
);

create index assignments_by_date on public.assignments (on_date);
create index assignments_by_person on public.assignments (person_id, on_date);

create table public.chores (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.people (id) on delete cascade,
  title text not null check (length(trim(title)) between 1 and 80),
  details text,
  starts_on date not null,
  ends_on date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chores_dates_in_order check (ends_on >= starts_on),
  -- One standing chore per resident at any time.
  constraint chores_one_per_person_at_a_time exclude using gist (
    person_id with =,
    daterange(starts_on, ends_on, '[]') with &&
  )
);

-- Structural seed: the duty types confirmed in 003 §3. No people, no Creston data.
insert into public.duty_types (key, name, confirmed_by, sort) values
  ('reception', 'Reception', 'admin', 1),
  ('night_phone', 'Night phone', 'admin', 2),
  ('kitchen_shift', 'Kitchen shift', 'housekeeping', 3),
  ('cake', 'Birthday cake', 'admin', 4);

create trigger assignments_touch before update on public.assignments
  for each row execute function private.touch_updated_at();
create trigger chores_touch before update on public.chores
  for each row execute function private.touch_updated_at();

alter table public.duty_types enable row level security;
alter table public.assignments enable row level security;
alter table public.chores enable row level security;
