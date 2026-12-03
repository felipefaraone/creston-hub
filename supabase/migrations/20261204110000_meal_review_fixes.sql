-- M2: fixes from the fresh review of the meals screens (4 December 2026, doc 15 part 6).
-- Each block names the finding it closes.

-- ---------------------------------------------------------------------------
-- H1. The cook must not learn away dates (doc 05 §3). Away periods are hidden in the absences
-- table, but the marks an away period writes carry absence_id, which the cook could read
-- (row rules cannot hide one column). The cook now reads marks through kitchen_marks(), which
-- returns only who eats what. The office and housekeeping keep reading the table.
-- ---------------------------------------------------------------------------

drop policy "own, kitchen and office read meal marks" on public.meal_overrides;
create policy "own, housekeeping and office read meal marks" on public.meal_overrides for select to authenticated
  using (person_id = (select private.my_person()) or private.is_kind('admin', 'housekeeping'));

create function public.kitchen_marks(from_date date, to_date date)
returns table (person_id uuid, on_date date, meal public.meal_kind, eating boolean, variant public.meal_variant)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_kind('cook', 'housekeeping', 'admin') then
    raise exception 'Only the kitchen, housekeeping and the office can do this' using errcode = 'insufficient_privilege';
  end if;
  if to_date < from_date or to_date - from_date > 31 then
    raise exception 'Ask for at most 31 days' using errcode = 'invalid_parameter_value';
  end if;
  return query
    select o.person_id, o.on_date, o.meal, o.eating, o.variant
    from public.meal_overrides o
    join public.people p on p.id = o.person_id and p.active
    where o.on_date between from_date and to_date;
end;
$$;

-- ---------------------------------------------------------------------------
-- M3. The kitchen list is every active resident, including one invited who has not signed in
-- yet, so she is counted as "never set up" and housekeeping can mark her meals.
-- ---------------------------------------------------------------------------

create function public.kitchen_residents()
returns table (id uuid, full_name text, nickname text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_kind('cook', 'housekeeping', 'admin') then
    raise exception 'Only the kitchen, housekeeping and the office can do this' using errcode = 'insufficient_privilege';
  end if;
  return query
    select p.id, p.full_name, p.nickname
    from public.people p
    where p.active
      and (
        exists (select 1 from public.accounts a where a.person_id = p.id and a.kind = 'resident')
        or exists (
          select 1 from public.invitations i
          where i.person_id = p.id and i.kind = 'resident' and i.accepted_at is null
        )
      )
    order by p.full_name;
end;
$$;

-- ---------------------------------------------------------------------------
-- M1 and L4. A guest is asked for in one call, so the request and the counted guest are made
-- together or not at all. One named friend, lunch or dinner (prototype `Guest`), with the
-- notice in settings (the existing guest trigger). Residents no longer add guest rows directly.
-- ---------------------------------------------------------------------------

create function public.ask_for_guest(on_date date, meal public.meal_kind, guest_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := case when private.is_kind('resident') then private.my_person() end;
  who text := trim(guest_name);
  req uuid;
begin
  if me is null then
    raise exception 'Only an active resident can do this' using errcode = 'insufficient_privilege';
  end if;
  if meal not in ('lunch', 'dinner') then
    raise exception 'Guests come to lunch or dinner' using errcode = 'check_violation';
  end if;
  if who is null or length(who) not between 1 and 60 then
    raise exception 'Give your friend''s name' using errcode = 'check_violation';
  end if;

  insert into public.requests (kind, created_by, route_to, subject)
  values ('guest', auth.uid(), 'housekeeping',
          who || ' at ' || meal::text || ', ' || to_char(on_date, 'FMDy FMDD Mon'))
  returning id into req;

  insert into public.guest_meals (request_id, host_person_id, on_date, meal, guests, guest_names, status)
  values (req, me, on_date, meal, 1, who, 'requested');

  return req;
end;
$$;

drop policy "a resident asks for her own guest" on public.guest_meals;

-- Withdrawing a guest request takes the guest off the count; housekeeping declining it marks the
-- guest declined. One call from the screen, so the request and the count never disagree.
create function private.guest_follows_request() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kind <> 'guest' or new.status = old.status then
    return null;
  end if;
  if new.status = 'withdrawn' then
    delete from public.guest_meals where request_id = new.id;
  elsif new.status = 'declined' then
    update public.guest_meals set status = 'declined' where request_id = new.id;
  end if;
  return null;
end;
$$;

create trigger requests_guest_follows after update of status on public.requests
  for each row execute function private.guest_follows_request();

-- Guest notice applies when a guest is asked for or moved to another day or meal, not when her
-- status changes (the office declining a guest for tomorrow must not be refused for notice).
create or replace function private.guest_meal_rules() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  notice int := (select (value #>> '{}')::int from public.settings where key = 'guest.notice_days');
begin
  if tg_op = 'UPDATE' and (new.on_date, new.meal) is not distinct from (old.on_date, old.meal) then
    return new;
  end if;
  if auth.uid() is not null and not private.is_kind('housekeeping') then
    if notice is null then
      raise exception 'Guest notice is not set' using errcode = 'check_violation';
    end if;
    if new.on_date < private.college_today() + notice then
      raise exception 'Guests need % day(s) notice', notice using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- L2. Saving the same choice again keeps who last changed it, so a no change save by
-- housekeeping does not show her "Housekeeping changed this". Runs after meal_overrides_rules
-- (triggers run in name order), so every deadline check still applies.
-- ---------------------------------------------------------------------------

create function private.meal_override_keep_author() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.eating, new.variant) is not distinct from (old.eating, old.variant) then
    new.changed_by := old.changed_by;
    new.changed_at := old.changed_at;
  end if;
  return new;
end;
$$;

create trigger meal_overrides_rules_keep_author before update on public.meal_overrides
  for each row execute function private.meal_override_keep_author();

-- ---------------------------------------------------------------------------
-- L5. The wording helper reads dates through the session settings: stable, not immutable.
-- ---------------------------------------------------------------------------

alter function private.meal_change_words(date, public.meal_kind, boolean, public.meal_variant) stable;

-- ---------------------------------------------------------------------------
-- Who can call what.
-- ---------------------------------------------------------------------------

revoke all on function public.kitchen_marks(date, date), public.kitchen_residents(),
  public.ask_for_guest(date, public.meal_kind, text) from public, anon;
grant execute on function public.kitchen_marks(date, date), public.kitchen_residents(),
  public.ask_for_guest(date, public.meal_kind, text) to authenticated;
revoke all on function private.guest_follows_request(), private.meal_override_keep_author()
  from public, anon, authenticated;
