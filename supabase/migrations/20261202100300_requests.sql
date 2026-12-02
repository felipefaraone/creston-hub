-- M1 step 2, migration 4 of 6: requests (cover, car, broken, guest, meal feedback, message).
--
-- Hard boundary 1: no misconduct or wellbeing intake. The request kinds are a closed list
-- (migration 1) with no such type, and a schema test fails if one is ever added.
-- The cook has no inbox (003 §2): no request can be routed to the cook.

create table public.requests (
  id uuid primary key default gen_random_uuid(),
  kind public.request_kind not null,
  status public.request_status not null default 'open',
  -- The account that asked. Kept if the account is later removed, for the 24 month retention.
  created_by uuid default auth.uid() references public.accounts (id) on delete set null,
  -- Who the request is about or addressed to, when not the asker (housekeeping messaging a resident).
  about_person_id uuid references public.people (id) on delete cascade,
  -- Which inbox: the office (admin) or housekeeping. Never the cook.
  route_to public.account_kind not null,
  -- Optional role tag for routing, such as the dean for the car (003 §4).
  route_role_id uuid references public.roles (id) on delete set null,
  -- Claimed by.
  owner uuid references public.accounts (id) on delete set null,
  subject text not null check (length(trim(subject)) between 1 and 120),
  body text check (body is null or length(body) <= 4000),
  -- Broken report photo, in private storage.
  photo_path text,
  -- Cover only: the duty she asks someone to take, and who took it.
  -- The duty stays hers until the request is confirmed (003 §3).
  assignment_id uuid references public.assignments (id) on delete cascade,
  covered_by_person_id uuid references public.people (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  closed_at timestamptz,
  constraint requests_never_routed_to_the_cook check (route_to in ('admin', 'housekeeping')),
  constraint requests_meal_feedback_goes_to_housekeeping
    check (kind <> 'meal_feedback' or route_to = 'housekeeping'),
  constraint requests_guests_go_to_housekeeping
    check (kind <> 'guest' or route_to = 'housekeeping'),
  constraint requests_cover_names_its_duty
    check ((kind = 'cover') = (assignment_id is not null)),
  constraint requests_only_cover_has_a_coverer
    check (kind = 'cover' or covered_by_person_id is null),
  constraint requests_closed_at_matches_status
    check ((status in ('done', 'declined', 'withdrawn')) = (closed_at is not null))
);

create index requests_inbox on public.requests (route_to, status, created_at);
create index requests_by_asker on public.requests (created_by, created_at);

create table public.request_messages (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.requests (id) on delete cascade,
  author uuid default auth.uid() references public.accounts (id) on delete set null,
  body text not null check (length(trim(body)) between 1 and 4000),
  created_at timestamptz not null default now()
);

create index request_messages_by_request on public.request_messages (request_id, created_at);

create trigger requests_touch before update on public.requests
  for each row execute function private.touch_updated_at();

alter table public.requests enable row level security;
alter table public.request_messages enable row level security;
