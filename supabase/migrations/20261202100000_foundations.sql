-- M1 step 2, migration 1 of 6: foundations.
-- Shared building blocks used by every later migration: the private schema, closed lists,
-- the updated_at trigger and the append only audit log.
--
-- Access rule for the whole schema: every table has Row Level Security switched on and no
-- grant to the anon or authenticated roles. Step 3 opens tables one by one, each with its
-- policies and its tests (doc 15). Until then the app can read and write nothing.

-- Tables created from here on are never exposed to the Data API roles by default.
-- (The staging project already has automatic grants off; this makes local and CI match.)
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on functions from anon, authenticated, public;
-- The service role (scheduled jobs only, never the browser) bypasses RLS by design and needs
-- explicit grants, because the staging project grants nothing automatically.
alter default privileges for role postgres in schema public grant all on tables to service_role;
alter default privileges for role postgres in schema public grant all on sequences to service_role;
alter default privileges for role postgres in schema public grant execute on functions to service_role;

create extension if not exists btree_gist with schema extensions;

-- Helpers that must never be reachable through the API live here.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Closed lists. Adding a value is a deliberate migration, never a typo in the app.
-- ---------------------------------------------------------------------------

create type public.account_kind as enum ('resident', 'admin', 'housekeeping', 'cook', 'committee');

-- Corridor colours are keys into the design tokens, never hex values (doc 12, step 1).
create type public.corridor_colour as enum ('yellow', 'red', 'blue');

-- Order matters: breakfast < lunch < dinner is used to decide which meals of a day are
-- already closed when a usual week change takes effect (S3).
create type public.meal_kind as enum ('breakfast', 'lunch', 'dinner');

-- normal for every meal; packed for lunch only; late for dinner only.
create type public.meal_variant as enum ('normal', 'packed', 'late');

-- Hard boundary 1: there is no misconduct or wellbeing type, and there never will be.
-- Disclosures go to the UNSW Gendered Violence Portal; the app links and stores nothing.
create type public.request_kind as enum ('cover', 'car', 'broken', 'guest', 'meal_feedback', 'message');

create type public.request_status as enum ('open', 'claimed', 'done', 'declined', 'withdrawn');

create type public.guest_status as enum ('requested', 'confirmed', 'declined');

create type public.rsvp_response as enum ('yes', 'no');

create type public.event_source as enum ('app', 'google');

-- One washer and one dryer [A]. A second machine is one added value.
create type public.laundry_machine as enum ('washer', 'dryer');

create type public.room_check_kind as enum ('move_in', 'move_out');

create type public.photo_status as enum ('pending', 'approved', 'rejected');

-- Change record 003 §5: seven always on, three optional.
create type public.notification_kind as enum (
  -- always on
  'roster_changed',
  'duty_tomorrow',
  'cover_confirmed',
  'meal_changed_by_housekeeping',
  'request_reply',
  'important_notice',
  'meal_reminder',
  -- optional
  'cover_requested',
  'diary_reminder',
  'notice'
);

-- ---------------------------------------------------------------------------
-- updated_at, kept by the database rather than trusted from the app.
-- ---------------------------------------------------------------------------

create function private.touch_updated_at() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Audit log (doc 05 §5): role changes, deactivations, guide edits, settings changes.
-- Append only. Rows older than 24 months may be deleted by the retention job (doc 05 §6);
-- nothing else can change or remove an entry, not even the database owner.
-- ---------------------------------------------------------------------------

create table public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor uuid default auth.uid(),
  action text not null check (action in ('insert', 'update', 'delete')),
  table_name text not null,
  row_id text,
  before jsonb,
  after jsonb
);

comment on table public.audit_log is
  'Append only. Who changed roles, account kinds, a person''s active state, guides or settings. Kept 24 months.';

create function private.audit_log_is_append_only() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and old.at < now() - interval '24 months' then
    return old;
  end if;
  raise exception 'audit_log is append only'
    using errcode = 'insufficient_privilege';
end;
$$;

create trigger audit_log_is_append_only
  before update or delete on public.audit_log
  for each row execute function private.audit_log_is_append_only();

-- Generic writer. The row identifier is read from the column named in the first trigger
-- argument, because a few audited tables have composite keys.
create function private.write_audit() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  key_column text := coalesce(tg_argv[0], 'id');
  row_json jsonb := to_jsonb(coalesce(new, old));
begin
  insert into public.audit_log (action, table_name, row_id, before, after)
  values (
    lower(tg_op),
    tg_table_name,
    row_json ->> key_column,
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end
  );
  return coalesce(new, old);
end;
$$;

alter table public.audit_log enable row level security;

-- ---------------------------------------------------------------------------
-- Settings: every value admin can change (doc 17). Meal cut offs, guest notice and laundry
-- hours are rows here, never constants in code. Seed rows are added by the migration that
-- owns each feature.
-- ---------------------------------------------------------------------------

create table public.settings (
  key text primary key check (key ~ '^[a-z][a-z_]*(\.[a-z][a-z_]*)*$'),
  value jsonb not null,
  description text not null,
  updated_by uuid default auth.uid(),
  updated_at timestamptz not null default now()
);

create trigger settings_touch before update on public.settings
  for each row execute function private.touch_updated_at();
create trigger settings_audit after insert or update or delete on public.settings
  for each row execute function private.write_audit('key');

insert into public.settings (key, value, description) values
  ('college.timezone', '"Australia/Sydney"',
   'Time zone for every deadline and every date shown in the app.');

alter table public.settings enable row level security;
