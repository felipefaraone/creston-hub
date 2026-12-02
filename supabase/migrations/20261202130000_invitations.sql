-- M1 step 4: invitations and sign in (decision L2, 2 December 2026).
--
-- Nobody signs up. The office invites a person; from then on she can sign in with her own email,
-- typing the 6 digit code Supabase sends her (decision L1). Two independent locks:
--   1. Before Supabase creates a login, it asks private.before_user_created. Anyone not invited
--      is refused and no Auth user is created. Switched on in the Supabase dashboard.
--   2. When an Auth user is created, private.link_new_user creates her login row from the
--      invitation. No invitation, no login row, and without a login row every rule refuses
--      (step 3). So even if lock 1 were switched off by mistake, an uninvited person reads nothing.

create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  email text not null check (email = lower(trim(email)) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  kind public.account_kind not null,
  -- The committee login belongs to no single person (003 §1).
  person_id uuid references public.people (id) on delete cascade,
  invited_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  constraint invitations_only_committee_has_no_person check ((kind = 'committee') = (person_id is null))
);

create unique index invitations_one_open_per_email on public.invitations (email) where accepted_at is null;

comment on table public.invitations is
  'Who may sign in for the first time. Read and cancelled by the office only. Accepted rows stay as the record of who invited whom.';

alter table public.invitations enable row level security;

create policy "the office reads invitations" on public.invitations for select to authenticated
  using (private.is_kind('admin'));
create policy "the office cancels an invitation not yet used" on public.invitations for delete to authenticated
  using (private.is_kind('admin') and accepted_at is null);

grant select, delete on public.invitations to authenticated;

create trigger invitations_audit after insert or update or delete on public.invitations
  for each row execute function private.write_audit('id');

-- ---------------------------------------------------------------------------
-- The office invites someone. Creates the person (except for the committee login) and the
-- invitation in one step. Returns the invitation id.
-- ---------------------------------------------------------------------------

create function public.invite_member(email text, full_name text, kind public.account_kind)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  address text := lower(trim(email));
  person uuid;
  invitation uuid;
begin
  if not private.is_kind('admin') then
    raise exception 'Only the office can invite' using errcode = 'insufficient_privilege';
  end if;
  if address is null or address !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'That email address does not look right' using errcode = 'invalid_parameter_value';
  end if;
  if exists (select 1 from auth.users u where lower(u.email) = address) then
    raise exception 'This email already has a login' using errcode = 'unique_violation';
  end if;
  if exists (select 1 from public.invitations i where i.email = address and i.accepted_at is null) then
    raise exception 'This email has already been invited' using errcode = 'unique_violation';
  end if;

  if kind = 'committee' then
    if exists (select 1 from public.accounts a where a.kind = 'committee')
       or exists (select 1 from public.invitations i where i.kind = 'committee' and i.accepted_at is null) then
      raise exception 'There is already a committee login' using errcode = 'unique_violation';
    end if;
  else
    if full_name is null or length(trim(full_name)) = 0 then
      raise exception 'A name is needed' using errcode = 'invalid_parameter_value';
    end if;
    insert into public.people (full_name) values (trim(full_name)) returning id into person;
    insert into public.person_details (person_id, email) values (person, address);
  end if;

  insert into public.invitations (email, kind, person_id, invited_by)
  values (address, kind, person, auth.uid())
  returning id into invitation;

  return invitation;
end;
$$;

revoke all on function public.invite_member(text, text, public.account_kind) from public, anon;
grant execute on function public.invite_member(text, text, public.account_kind) to authenticated;

-- ---------------------------------------------------------------------------
-- Lock 1: Supabase Auth asks this before creating any login.
-- Configured in the dashboard: Authentication, Hooks, Before User Created, Postgres function
-- private.before_user_created.
-- ---------------------------------------------------------------------------

create function private.before_user_created(event jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  address text := lower(trim(event -> 'user' ->> 'email'));
begin
  if exists (
    select 1 from public.invitations i
    left join public.people p on p.id = i.person_id
    where i.email = address and i.accepted_at is null and (i.person_id is null or p.active)
  ) then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object('error', jsonb_build_object(
    'http_code', 403,
    'message', 'This email has not been invited to Creston Hub. Please ask the office.'
  ));
end;
$$;

-- ---------------------------------------------------------------------------
-- Lock 2: a new Auth user gets her login row only from an open invitation.
-- ---------------------------------------------------------------------------

create function private.link_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  inv public.invitations;
begin
  select i.* into inv
  from public.invitations i
  left join public.people p on p.id = i.person_id
  where i.email = lower(trim(new.email)) and i.accepted_at is null and (i.person_id is null or p.active)
  limit 1;

  if inv.id is not null then
    insert into public.accounts (id, kind, person_id) values (new.id, inv.kind, inv.person_id);
    update public.invitations set accepted_at = now() where id = inv.id;
  end if;
  return new;
end;
$$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.link_new_user();

-- ---------------------------------------------------------------------------
-- Deactivation also withdraws any invitation she has not used yet.
-- ---------------------------------------------------------------------------

create or replace function private.offboard() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  today date := private.college_today();
begin
  delete from public.assignments where person_id = new.id and on_date >= today;
  delete from public.laundry_bookings where person_id = new.id and on_date >= today;
  delete from public.guest_meals where host_person_id = new.id and status = 'requested' and on_date >= today;
  delete from public.push_subscriptions s using public.accounts a where s.account_id = a.id and a.person_id = new.id;
  delete from public.invitations where person_id = new.id and accepted_at is null;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Who can call what. Supabase Auth runs as supabase_auth_admin and needs the hook only.
-- ---------------------------------------------------------------------------

revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function
  private.my_kind(),
  private.my_person(),
  private.is_kind(public.account_kind[]),
  private.duty_key(uuid),
  private.can_converse(uuid),
  private.person_active(uuid)
to authenticated;

grant usage on schema private to supabase_auth_admin;
grant execute on function private.before_user_created(jsonb) to supabase_auth_admin;
