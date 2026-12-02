-- M1 step 2, migration 2 of 6: who is in the house and how they log in.
--
-- S1: Row Level Security decides access per row, not per column. Anything that not every
-- member should see therefore lives in its own table:
--   people          name, nickname, photo, corridor, birthday. The directory.
--   person_details  email, mobile, room, under 18 flag. Self, admin and housekeeping only (step 3).

create table public.corridors (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(trim(name)) between 1 and 60),
  colour public.corridor_colour not null,
  nickname text check (nickname is null or length(trim(nickname)) between 1 and 60),
  sort smallint not null default 0
);

create table public.people (
  id uuid primary key default gen_random_uuid(),
  -- College record, read only for the person herself (003 §5).
  full_name text not null check (length(trim(full_name)) between 1 and 120),
  nickname text check (nickname is null or length(trim(nickname)) between 1 and 40),
  -- Path in private storage of the approved photo. Never a public URL.
  photo_path text,
  corridor_id uuid references public.corridors (id) on delete set null,
  -- Day and month only. No year is ever held (doc 05 §7). 29 February is allowed.
  birthday_day smallint,
  birthday_month smallint,
  active boolean not null default true,
  deactivated_at timestamptz,
  started_on date,
  ends_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint people_birthday_both_or_neither
    check ((birthday_day is null) = (birthday_month is null)),
  constraint people_birthday_is_a_real_day check (
    birthday_month is null
    or (
      birthday_month between 1 and 12
      and birthday_day between 1 and case
        when birthday_month = 2 then 29
        when birthday_month in (4, 6, 9, 11) then 30
        else 31
      end
    )
  ),
  constraint people_deactivation_is_recorded check (active = (deactivated_at is null)),
  constraint people_stay_dates_in_order check (ends_on is null or started_on is null or ends_on >= started_on)
);

comment on column public.people.active is
  'Offboarding is load bearing (doc 05 §5). Step 3 makes every policy check this, so a deactivated person sees nothing even with a live session.';

create table public.person_details (
  person_id uuid primary key references public.people (id) on delete cascade,
  email text check (email is null or email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  -- Stored in international form: +61 4XX XXX XXX without spaces. The app converts 04XX input.
  mobile text check (mobile is null or mobile ~ '^\+614[0-9]{8}$'),
  -- Sensitive by context (doc 05 §3): name mapped to room. Never exported, never in a digest.
  room text check (room is null or length(trim(room)) between 1 and 20),
  -- B3: nobody under 18 at present, but it may happen (003 §9). Present from day one.
  under18 boolean not null default false,
  updated_at timestamptz not null default now()
);

create unique index person_details_email_unique on public.person_details (lower(email)) where email is not null;

comment on table public.person_details is
  'Private fields split from people (S1). Readable by the person, admin and housekeeping only.';

create table public.roles (
  id uuid primary key default gen_random_uuid(),
  key text not null unique check (key ~ '^[a-z][a-z_]*$'),
  label text not null
);

comment on table public.roles is
  'Role tags (tutor, mentor, chaplain, receptionist, onsite staff, head of college, dean). Data only: they route requests and change display, never permissions (003 §1).';

create table public.person_roles (
  person_id uuid not null references public.people (id) on delete cascade,
  role_id uuid not null references public.roles (id) on delete cascade,
  primary key (person_id, role_id)
);

-- One row per login. The id is the Supabase Auth user id.
create table public.accounts (
  id uuid primary key references auth.users (id) on delete cascade,
  kind public.account_kind not null,
  -- The House Committee is one shared login with no person behind it (003 §1).
  -- Every other account belongs to exactly one person.
  person_id uuid references public.people (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint accounts_only_committee_has_no_person
    check ((kind = 'committee') = (person_id is null))
);

create unique index accounts_one_login_per_person on public.accounts (person_id) where person_id is not null;
create unique index accounts_one_committee_login on public.accounts (kind) where kind = 'committee';

-- Seeded role tags. Structural, not personal: no names, no Creston data.
insert into public.roles (key, label) values
  ('tutor', 'Resident tutor'),
  ('mentor', 'Mentor'),
  ('chaplain', 'Chaplain'),
  ('receptionist', 'Receptionist'),
  ('onsite_staff', 'Onsite staff'),
  ('head_of_college', 'Head of College'),
  ('dean', 'Dean of College');

create trigger people_touch before update on public.people
  for each row execute function private.touch_updated_at();
create trigger person_details_touch before update on public.person_details
  for each row execute function private.touch_updated_at();

-- Audit (doc 05 §5): role changes, account kind changes, deactivation.
create trigger person_roles_audit after insert or delete on public.person_roles
  for each row execute function private.write_audit('person_id');
create trigger accounts_audit after insert or update or delete on public.accounts
  for each row execute function private.write_audit('id');
create trigger people_active_audit after update of active on public.people
  for each row when (old.active is distinct from new.active)
  execute function private.write_audit('id');

alter table public.corridors enable row level security;
alter table public.people enable row level security;
alter table public.person_details enable row level security;
alter table public.roles enable row level security;
alter table public.person_roles enable row level security;
alter table public.accounts enable row level security;
