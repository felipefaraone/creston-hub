-- M1 step 2, migration 6 of 6: house, diary, notifications, and the final lockdown.

-- ---------------------------------------------------------------------------
-- Events and RSVPs. Google Calendar events (committee, read only ICS pull) carry the
-- calendar's own id so the hourly import updates rows instead of duplicating them.
-- ---------------------------------------------------------------------------

create table public.events (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 1 and 120),
  details text,
  location text,
  starts_at timestamptz not null,
  ends_at timestamptz,
  rsvp_required boolean not null default false,
  source public.event_source not null default 'app',
  external_uid text unique,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint events_times_in_order check (ends_at is null or ends_at >= starts_at),
  constraint events_imported_rows_carry_their_id check ((source = 'google') = (external_uid is not null))
);

create index events_by_start on public.events (starts_at);

create table public.rsvps (
  event_id uuid not null references public.events (id) on delete cascade,
  person_id uuid not null references public.people (id) on delete cascade,
  response public.rsvp_response not null,
  responded_at timestamptz not null default now(),
  primary key (event_id, person_id)
);

-- ---------------------------------------------------------------------------
-- Notices. Principle 5: stale content is the failure mode, so expiry is mandatory.
-- ---------------------------------------------------------------------------

create table public.notices (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 1 and 120),
  body text not null default '',
  -- Important notices are always notified; the others follow the reader's preference.
  important boolean not null default false,
  published_at timestamptz not null default now(),
  expires_at timestamptz not null,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  constraint notices_expire_after_publishing check (expires_at > published_at)
);

create index notices_live on public.notices (expires_at);

-- Per reader unread state. Readable by the reader herself only (step 3): this is not a read
-- receipt for staff.
create table public.notice_reads (
  notice_id uuid not null references public.notices (id) on delete cascade,
  account_id uuid not null references public.accounts (id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (notice_id, account_id)
);

-- ---------------------------------------------------------------------------
-- Guides (how to articles). Every guide carries a review date shown to the reader.
-- Settling in tasks (003 §5) are guides marked as such; residents tick them.
-- ---------------------------------------------------------------------------

create table public.guides (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title text not null check (length(trim(title)) between 1 and 120),
  body_md text not null default '',
  category text,
  review_due_on date not null,
  settling_task boolean not null default false,
  sort smallint not null default 0,
  updated_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.guide_ticks (
  guide_id uuid not null references public.guides (id) on delete cascade,
  person_id uuid not null references public.people (id) on delete cascade,
  done_at timestamptz not null default now(),
  primary key (guide_id, person_id)
);

-- ---------------------------------------------------------------------------
-- Laundry (003 §5): half hour slots, up to three in a row, no double booking.
-- Opening hours are settings, checked by a trigger.
-- ---------------------------------------------------------------------------

create table public.laundry_bookings (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.people (id) on delete cascade,
  machine public.laundry_machine not null,
  on_date date not null,
  starts_at time not null,
  ends_at time not null,
  created_at timestamptz not null default now(),
  constraint laundry_ends_after_it_starts check (ends_at > starts_at),
  constraint laundry_at_most_three_slots check (ends_at - starts_at <= interval '90 minutes'),
  constraint laundry_on_the_half_hour check (
    extract(second from starts_at) = 0 and extract(minute from starts_at)::int % 30 = 0
    and extract(second from ends_at) = 0 and extract(minute from ends_at)::int % 30 = 0
  ),
  constraint laundry_no_double_booking exclude using gist (
    machine with =,
    tsrange(on_date + starts_at, on_date + ends_at) with &&
  )
);

create index laundry_by_day on public.laundry_bookings (on_date);

insert into public.settings (key, value, description) values
  ('laundry.opens', '"07:00"', 'Earliest laundry slot start.'),
  ('laundry.closes', '"22:30"', 'Latest laundry slot end.');

create function private.laundry_within_hours() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  opens time := (select value #>> '{}' from public.settings where key = 'laundry.opens')::time;
  closes time := (select value #>> '{}' from public.settings where key = 'laundry.closes')::time;
begin
  if new.starts_at < opens or new.ends_at > closes then
    raise exception 'Laundry is open from % to %', to_char(opens, 'HH24:MI'), to_char(closes, 'HH24:MI')
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger laundry_within_hours before insert or update on public.laundry_bookings
  for each row execute function private.laundry_within_hours();

-- ---------------------------------------------------------------------------
-- Move in and move out room checklist (003 §5). Housekeeping only.
-- No amounts: charges for damage are fees, out of scope (hard boundary 2).
-- ---------------------------------------------------------------------------

create table public.room_checks (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.people (id) on delete cascade,
  kind public.room_check_kind not null,
  checked_on date not null,
  items jsonb not null default '[]' check (jsonb_typeof(items) = 'array'),
  notes text,
  checked_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (person_id, kind, checked_on)
);

-- Feast days on the cook and housekeeping calendar (003 §5).
create table public.feasts (
  id uuid primary key default gen_random_uuid(),
  on_date date not null,
  name text not null check (length(trim(name)) between 1 and 80),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (on_date, name)
);

-- ---------------------------------------------------------------------------
-- Notifications (doc 16). Seven always on, three optional (003 §5).
-- ---------------------------------------------------------------------------

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  kind public.notification_kind not null,
  title text not null,
  body text,
  -- An in app path. Never a room number or other sensitive by context detail (doc 05 §3).
  link_path text check (link_path is null or link_path ~ '^/'),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  pushed_at timestamptz
);

create index notifications_inbox on public.notifications (account_id, created_at desc);

-- Only the three optional kinds can be switched off. A row for an always on kind is refused.
create table public.notification_prefs (
  account_id uuid not null references public.accounts (id) on delete cascade,
  kind public.notification_kind not null,
  enabled boolean not null,
  primary key (account_id, kind),
  constraint notification_prefs_only_optional_kinds
    check (kind in ('cover_requested', 'diary_reminder', 'notice'))
);

-- Web Push endpoints, one per installed device. Used by the push job (step 6, M5).
create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts (id) on delete cascade,
  endpoint text not null unique check (endpoint ~ '^https://'),
  p256dh text not null,
  auth_key text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);

-- Profile photos waiting for office approval (003 §5).
create table public.photo_queue (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.people (id) on delete cascade,
  storage_path text not null,
  status public.photo_status not null default 'pending',
  submitted_at timestamptz not null default now(),
  reviewed_by uuid,
  reviewed_at timestamptz,
  constraint photo_queue_review_recorded check ((status = 'pending') = (reviewed_at is null))
);

create unique index photo_queue_one_pending_per_person on public.photo_queue (person_id) where status = 'pending';

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------

create trigger events_touch before update on public.events
  for each row execute function private.touch_updated_at();
create trigger guides_touch before update on public.guides
  for each row execute function private.touch_updated_at();
create trigger room_checks_touch before update on public.room_checks
  for each row execute function private.touch_updated_at();

-- Audit: guide edits (doc 05 §5).
create trigger guides_audit after insert or update or delete on public.guides
  for each row execute function private.write_audit('id');

alter table public.events enable row level security;
alter table public.rsvps enable row level security;
alter table public.notices enable row level security;
alter table public.notice_reads enable row level security;
alter table public.guides enable row level security;
alter table public.guide_ticks enable row level security;
alter table public.laundry_bookings enable row level security;
alter table public.room_checks enable row level security;
alter table public.feasts enable row level security;
alter table public.notifications enable row level security;
alter table public.notification_prefs enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.photo_queue enable row level security;

-- ---------------------------------------------------------------------------
-- Lockdown. Whatever the platform defaults were, the browser roles hold no privilege on any
-- table, sequence or function in public, and none in private. Step 3 grants table by table,
-- each grant arriving with its policies and tests.
-- ---------------------------------------------------------------------------

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from anon, authenticated, public;
revoke all on all functions in schema private from anon, authenticated, public;

grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
