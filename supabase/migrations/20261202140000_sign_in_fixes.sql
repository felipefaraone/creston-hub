-- M1 step 4: fixes from the fresh review of sign in and invitations (2 December 2026).

-- ---------------------------------------------------------------------------
-- Critical. An invitation is claimed only by proving control of the inbox.
-- Supabase also accepts sign up with a password from anyone holding the public key. Without this
-- fix, someone who merely knew an invited email could sign up with a password and receive the
-- invited person's login. Now:
--   * the login row is created only once Supabase has confirmed the email (the person typed the
--     code from her inbox), never when the Auth user is first created;
--   * a session that was signed in with a password counts as no member at all, so a password set
--     by someone else on her Auth user opens nothing. Creston Hub never uses passwords.
-- Confirm email must be on in every environment (doc 14).
-- ---------------------------------------------------------------------------

create or replace function private.signed_in_without_password() returns boolean
language sql
stable
set search_path = ''
as $$
  select not coalesce((auth.jwt() -> 'amr') @> '[{"method": "password"}]'::jsonb, false);
$$;

create or replace function private.my_kind() returns public.account_kind
language sql
stable
security definer
set search_path = ''
as $$
  select a.kind
  from public.accounts a
  left join public.people p on p.id = a.person_id
  where a.id = auth.uid()
    and (a.person_id is null or p.active)
    and private.signed_in_without_password();
$$;

create or replace function private.my_person() returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select a.person_id
  from public.accounts a
  join public.people p on p.id = a.person_id
  where a.id = auth.uid() and p.active
    and private.signed_in_without_password();
$$;

-- Emails are plain ASCII. Lookalike characters (such as the Kelvin sign, which lower() turns
-- into a k) cannot match an invitation.
alter table public.invitations
  add constraint invitations_plain_email check (email ~ '^[!-~]+$');

create or replace function private.before_user_created(event jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  raw text := trim(event -> 'user' ->> 'email');
  address text := lower(raw);
begin
  if raw is not null and raw ~ '^[!-~]+$' and exists (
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

-- Links a confirmed Auth user to her open invitation. Called when Supabase confirms the email,
-- and by invite_member when the Auth user already exists and is confirmed.
create or replace function private.link_confirmed_user(user_id uuid) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  raw text;
  inv public.invitations;
begin
  select trim(u.email) into raw from auth.users u where u.id = user_id and u.email_confirmed_at is not null;
  if raw is null or raw !~ '^[!-~]+$' or exists (select 1 from public.accounts a where a.id = user_id) then
    return false;
  end if;

  select i.* into inv
  from public.invitations i
  left join public.people p on p.id = i.person_id
  where i.email = lower(raw) and i.accepted_at is null and (i.person_id is null or p.active)
  limit 1;

  if inv.id is null then
    return false;
  end if;
  insert into public.accounts (id, kind, person_id) values (user_id, inv.kind, inv.person_id);
  update public.invitations set accepted_at = now() where id = inv.id;
  return true;
end;
$$;

create or replace function private.link_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.email_confirmed_at is not null then
    perform private.link_confirmed_user(new.id);
  end if;
  return new;
end;
$$;

drop trigger on_auth_user_created on auth.users;
create trigger on_auth_user_confirmed after insert or update of email_confirmed_at on auth.users
  for each row execute function private.link_new_user();

-- ---------------------------------------------------------------------------
-- Office dead ends (finding 4).
--   * Inviting someone already in the directory uses her record: pass her person id, or the
--     email already on file finds her. A person who had left is brought back.
--   * Cancelling an unused invitation also takes the person out of the directory (deactivated,
--     not deleted), so a mistaken invitation leaves nothing behind; inviting again restores her.
--   * An Auth user left without a login (her invitation was cancelled mid sign in) can be
--     invited again, and is linked at once.
-- ---------------------------------------------------------------------------

drop function public.invite_member(text, text, public.account_kind);

create function public.invite_member(email text, full_name text, kind public.account_kind, person uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  address text := lower(trim(email));
  target uuid := person;
  on_file uuid;
  invitation uuid;
  existing_user uuid;
begin
  if not private.is_kind('admin') then
    raise exception 'Only the office can invite' using errcode = 'insufficient_privilege';
  end if;
  if address is null or trim(email) !~ '^[!-~]+$' or address !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'That email address does not look right' using errcode = 'invalid_parameter_value';
  end if;
  if exists (select 1 from auth.users u join public.accounts a on a.id = u.id where lower(u.email) = address) then
    raise exception 'This email already has a login. If she has left and is returning, reactivate her instead' using errcode = 'unique_violation';
  end if;
  if exists (select 1 from public.invitations i where i.email = address and i.accepted_at is null) then
    raise exception 'This email has already been invited' using errcode = 'unique_violation';
  end if;

  if kind = 'committee' then
    if target is not null then
      raise exception 'The committee login belongs to no person' using errcode = 'invalid_parameter_value';
    end if;
    if exists (select 1 from public.accounts a where a.kind = 'committee')
       or exists (select 1 from public.invitations i where i.kind = 'committee' and i.accepted_at is null) then
      raise exception 'There is already a committee login' using errcode = 'unique_violation';
    end if;
  else
    select d.person_id into on_file from public.person_details d where lower(d.email) = address;
    if target is null then
      target := on_file;
    elsif on_file is not null and on_file <> target then
      raise exception 'This email belongs to someone else in the directory' using errcode = 'unique_violation';
    end if;

    if target is null then
      if full_name is null or length(trim(full_name)) = 0 then
        raise exception 'A name is needed' using errcode = 'invalid_parameter_value';
      end if;
      insert into public.people (full_name) values (trim(full_name)) returning id into target;
    else
      if not exists (select 1 from public.people p where p.id = target) then
        raise exception 'That person is not in the directory' using errcode = 'invalid_parameter_value';
      end if;
      if exists (select 1 from public.accounts a where a.person_id = target) then
        raise exception 'This person already has a login. If she has left and is returning, reactivate her instead' using errcode = 'unique_violation';
      end if;
      update public.people set active = true, deactivated_at = null where id = target and not active;
    end if;

    insert into public.person_details (person_id, email) values (target, address)
    on conflict (person_id) do update set email = excluded.email;
  end if;

  insert into public.invitations (email, kind, person_id, invited_by)
  values (address, kind, case when kind = 'committee' then null else target end, auth.uid())
  returning id into invitation;

  select u.id into existing_user from auth.users u
  where lower(u.email) = address and u.email_confirmed_at is not null
  limit 1;
  if existing_user is not null then
    perform private.link_confirmed_user(existing_user);
  end if;

  return invitation;
end;
$$;

create function public.cancel_invitation(invitation uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  inv public.invitations;
begin
  if not private.is_kind('admin') then
    raise exception 'Only the office can cancel an invitation' using errcode = 'insufficient_privilege';
  end if;
  select i.* into inv from public.invitations i where i.id = invitation and i.accepted_at is null;
  if inv.id is null then
    raise exception 'No unused invitation with that id' using errcode = 'invalid_parameter_value';
  end if;
  delete from public.invitations where id = inv.id;
  if inv.person_id is not null and not exists (select 1 from public.accounts a where a.person_id = inv.person_id) then
    update public.people set active = false, deactivated_at = now() where id = inv.person_id and active;
  end if;
end;
$$;

-- Cancelling goes through cancel_invitation only.
drop policy "the office cancels an invitation not yet used" on public.invitations;
revoke delete on public.invitations from authenticated;

-- ---------------------------------------------------------------------------
-- Functions created in private from now on are not callable by default (finding 7).
-- ---------------------------------------------------------------------------

alter default privileges for role postgres in schema private revoke execute on functions from public;

revoke all on function public.invite_member(text, text, public.account_kind, uuid), public.cancel_invitation(uuid)
  from public, anon;
grant execute on function public.invite_member(text, text, public.account_kind, uuid), public.cancel_invitation(uuid)
  to authenticated;

revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function
  private.my_kind(),
  private.my_person(),
  private.is_kind(public.account_kind[]),
  private.duty_key(uuid),
  private.can_converse(uuid),
  private.person_active(uuid)
to authenticated;
grant execute on function private.before_user_created(jsonb) to supabase_auth_admin;
