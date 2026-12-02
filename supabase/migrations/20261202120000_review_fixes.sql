-- M1 step 3, migration 5: fixes from the fresh review of the access rules and meal logic
-- (2 December 2026). Each block names the finding it closes.

-- ---------------------------------------------------------------------------
-- Settings fail closed (finding 3). A setting's name cannot change, and each value is checked.
-- A missing or malformed deadline makes the meal closed, never open.
-- ---------------------------------------------------------------------------

create function private.validate_setting() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v jsonb := new.value;
  is_int boolean := jsonb_typeof(v) = 'number' and (v #>> '{}')::numeric = trunc((v #>> '{}')::numeric);
  hhmm text := '^([01][0-9]|2[0-3]):[0-5][0-9]$';
begin
  if tg_op = 'UPDATE' and new.key <> old.key then
    raise exception 'A setting''s name cannot change' using errcode = 'check_violation';
  end if;

  if new.key like 'meal.%.closes' then
    if jsonb_typeof(v) <> 'object'
       or jsonb_typeof(v -> 'days_before') <> 'number'
       or (v ->> 'days_before')::numeric not in (0, 1, 2, 3, 4, 5, 6, 7)
       or coalesce(v ->> 'at', '') !~ hhmm then
      raise exception 'A meal deadline needs days_before (0 to 7) and a time like 09:00' using errcode = 'check_violation';
    end if;
  elsif new.key = 'guest.notice_days' then
    if not is_int or (v #>> '{}')::int not between 0 and 30 then
      raise exception 'Guest notice must be a whole number of days, 0 to 30' using errcode = 'check_violation';
    end if;
  elsif new.key = 'meal.reminder_minutes_before_close' then
    if not is_int or (v #>> '{}')::int not between 5 and 240 then
      raise exception 'The meal reminder must be 5 to 240 minutes' using errcode = 'check_violation';
    end if;
  elsif new.key in ('laundry.opens', 'laundry.closes') then
    if jsonb_typeof(v) <> 'string' or (v #>> '{}') !~ hhmm then
      raise exception 'Laundry hours need a time like 07:00' using errcode = 'check_violation';
    end if;
  elsif new.key in ('laundry.max_days_ahead', 'laundry.max_future_bookings') then
    if not is_int or (v #>> '{}')::int not between 1 and 31 then
      raise exception 'Laundry limits must be a whole number, 1 to 31' using errcode = 'check_violation';
    end if;
  elsif new.key = 'college.timezone' then
    if jsonb_typeof(v) <> 'string' or not exists (select 1 from pg_catalog.pg_timezone_names where name = (v #>> '{}')) then
      raise exception 'Unknown time zone' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;

create trigger settings_validate before insert or update on public.settings
  for each row execute function private.validate_setting();

create or replace function private.meal_open(on_date date, meal public.meal_kind, variant public.meal_variant default 'normal')
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(private.meal_closes_at(on_date, meal, variant) > now(), false);
$$;

-- Every choice of a meal still open: breakfast; lunch and packed lunch; dinner and late dinner.
create function private.meal_fully_open(on_date date, meal public.meal_kind)
returns boolean
language sql
stable
set search_path = ''
as $$
  select private.meal_open(on_date, meal, 'normal')
     and private.meal_open(on_date, meal, case meal when 'lunch' then 'packed'::public.meal_variant
                                                    when 'dinner' then 'late'::public.meal_variant
                                                    else 'normal'::public.meal_variant end);
$$;

-- ---------------------------------------------------------------------------
-- Clearing a mark falls back to the usual week, whose choice may already be closed (finding 1).
-- So clearing needs every choice of that meal open. A mark that says eating is never part of an
-- away period (finding 11: her own change inside the period detaches it).
-- ---------------------------------------------------------------------------

create or replace function private.meal_override_rules() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.meal_variant;
begin
  if tg_op <> 'DELETE' and new.eating then
    new.absence_id := null;
  end if;

  if auth.uid() is null or private.is_kind('housekeeping') then
    if tg_op <> 'DELETE' then
      new.changed_by := auth.uid();
      new.changed_at := now();
      return new;
    end if;
    return old;
  end if;

  if tg_op = 'DELETE' then
    if not private.meal_fully_open(old.on_date, old.meal) then
      raise exception 'This meal has closed' using errcode = 'check_violation';
    end if;
    return old;
  end if;

  if tg_op = 'UPDATE'
     and (new.person_id, new.on_date, new.meal) is distinct from (old.person_id, old.on_date, old.meal) then
    raise exception 'A mark cannot be moved to another day or meal' using errcode = 'check_violation';
  end if;

  target := case when new.eating then new.variant else 'normal' end;
  if not private.meal_open(new.on_date, new.meal, target) then
    raise exception 'This meal has closed' using errcode = 'check_violation';
  end if;

  if new.absence_id is not null and not exists (
    select 1 from public.absences a where a.id = new.absence_id and a.person_id = new.person_id
  ) then
    raise exception 'That away period is not yours' using errcode = 'check_violation';
  end if;

  new.changed_by := auth.uid();
  new.changed_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Usual week start point (finding 2 and 11). It starts right after the latest meal that has any
-- choice closed, so no closed meal is rewritten whatever order the deadlines close in. It never
-- starts before a version already saved, so a later change to the deadline settings cannot let
-- an older version override a newer one. An empty list is allowed; a missing one is not.
-- ---------------------------------------------------------------------------

create or replace function public.set_my_usual_week(slots jsonb)
returns table (starts_date date, starts_meal public.meal_kind)
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := case when private.is_kind('resident') then private.my_person() end;
  today date := private.college_today();
  d date;
  m public.meal_kind;
  last_date date;
  last_meal public.meal_kind;
  start_date date;
  start_meal public.meal_kind;
  saved_date date;
  saved_meal public.meal_kind;
  pattern uuid;
begin
  if me is null then
    raise exception 'Only an active resident can do this' using errcode = 'insufficient_privilege';
  end if;
  if slots is null or jsonb_typeof(slots) <> 'array' then
    raise exception 'slots must be a list' using errcode = 'invalid_parameter_value';
  end if;

  -- Deadlines are at most 7 days before the meal (settings validation), so nothing after
  -- today + 8 can be closed yet.
  for i in 0..8 loop
    d := today + i;
    foreach m in array enum_range(null::public.meal_kind) loop
      if not private.meal_fully_open(d, m) then
        last_date := d;
        last_meal := m;
      end if;
    end loop;
  end loop;

  if last_date is null then
    start_date := today;
    start_meal := 'breakfast';
  elsif last_meal = 'dinner' then
    start_date := last_date + 1;
    start_meal := 'breakfast';
  else
    start_date := last_date;
    start_meal := case last_meal when 'breakfast' then 'lunch'::public.meal_kind else 'dinner'::public.meal_kind end;
  end if;

  select p.applies_from_date, p.applies_from_meal into saved_date, saved_meal
  from public.meal_patterns p
  where p.person_id = me
  order by p.applies_from_date desc, p.applies_from_meal desc
  limit 1;

  if saved_date is not null and (saved_date, saved_meal) > (start_date, start_meal) then
    start_date := saved_date;
    start_meal := saved_meal;
  end if;

  select p.id into pattern from public.meal_patterns p
  where p.person_id = me and p.applies_from_date = start_date and p.applies_from_meal = start_meal;

  if pattern is null then
    insert into public.meal_patterns (person_id, applies_from_date, applies_from_meal, created_by)
    values (me, start_date, start_meal, auth.uid())
    returning id into pattern;
  else
    delete from public.meal_pattern_slots where pattern_id = pattern;
  end if;

  insert into public.meal_pattern_slots (pattern_id, weekday, meal, variant)
  select pattern, x.weekday, x.meal, x.variant
  from jsonb_to_recordset(slots) as x (weekday smallint, meal public.meal_kind, variant public.meal_variant);

  return query select start_date, start_meal;
end;
$$;

-- ---------------------------------------------------------------------------
-- "I am back" keeps the record of the days already away (finding 11) and only returns meals
-- whose every choice is still open (finding 1). A meal with one choice already closed stays
-- marked not eating, detached from the away period, so she can mark the open choice herself.
-- ---------------------------------------------------------------------------

create or replace function public.cancel_away(away uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := case when private.is_kind('resident') then private.my_person() end;
  today date := private.college_today();
  began date;
begin
  select a.starts_on into began from public.absences a where a.id = away and a.person_id = me;
  if me is null or began is null then
    raise exception 'That away period is not yours' using errcode = 'insufficient_privilege';
  end if;

  delete from public.meal_overrides o
  where o.absence_id = away and private.meal_fully_open(o.on_date, o.meal);

  if began > today then
    delete from public.absences where id = away;
  else
    update public.meal_overrides set absence_id = null where absence_id = away and on_date > today;
    update public.absences set ends_on = today where id = away and ends_on > today;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Guests (finding 3 and 9): notice fails closed, and a guest attaches only to an open request.
-- ---------------------------------------------------------------------------

create or replace function private.guest_meal_rules() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  notice int := (select (value #>> '{}')::int from public.settings where key = 'guest.notice_days');
begin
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

drop policy "a resident asks for her own guest" on public.guest_meals;
create policy "a resident asks for her own guest" on public.guest_meals for insert to authenticated
  with check (
    private.is_kind('resident')
    and host_person_id = (select private.my_person())
    and status = 'requested'
    and exists (
      select 1 from public.requests r
      where r.id = request_id and r.created_by = auth.uid() and r.kind = 'guest' and r.status = 'open'
    )
  );

-- ---------------------------------------------------------------------------
-- Requests (findings 4, 5, 9).
-- ---------------------------------------------------------------------------

-- Other residents see open cover requests, so a cover request carries no text or photo. Any
-- reason goes in the conversation, which only the participants see.
alter table public.requests
  add constraint requests_cover_has_no_text_or_photo
    check (kind <> 'cover' or (body is null and photo_path is null));

-- Who a request is from, who it is about, its kind and its duty never change. Only the office
-- can move a request to another inbox.
create or replace function private.guard_requests() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if (new.created_by, new.about_person_id, new.kind, new.assignment_id)
     is distinct from (old.created_by, old.about_person_id, old.kind, old.assignment_id) then
    raise exception 'Who a request is from or about, its kind and its duty cannot change'
      using errcode = 'insufficient_privilege';
  end if;
  if new.route_to <> old.route_to and not private.is_kind('admin') then
    raise exception 'Only the office can move a request to another inbox' using errcode = 'insufficient_privilege';
  end if;
  if private.is_kind('admin')
     or (private.is_kind('housekeeping') and old.route_to = 'housekeeping') then
    return new;
  end if;
  if old.status in ('open', 'offered') and new.status = 'withdrawn'
     and private.only_changed(to_jsonb(old), to_jsonb(new), array['status', 'closed_at', 'updated_at']) then
    new.closed_at := coalesce(new.closed_at, now());
    return new;
  end if;
  raise exception 'You can only withdraw your own request while it is open'
    using errcode = 'insufficient_privilege';
end;
$$;

-- A cover request goes to whoever confirms that duty: the office, or housekeeping for kitchen
-- shifts (003 §3). The asker cannot choose.
create function private.route_cover() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kind = 'cover' and new.assignment_id is not null then
    new.route_to := (
      select d.confirmed_by from public.assignments a
      join public.duty_types d on d.id = a.duty_type_id
      where a.id = new.assignment_id
    );
  end if;
  return new;
end;
$$;

create trigger requests_route_cover before insert on public.requests
  for each row execute function private.route_cover();

-- ---------------------------------------------------------------------------
-- Laundry limits (finding 6). Assumptions [A] until Creston says otherwise; admin edits them.
-- ---------------------------------------------------------------------------

insert into public.settings (key, value, description) values
  ('laundry.max_days_ahead', '7', 'How many days ahead a resident can book the laundry. Assumption until Creston confirms.'),
  ('laundry.max_future_bookings', '4', 'How many upcoming laundry bookings one resident can hold at once. Assumption until Creston confirms.');

create or replace function private.laundry_within_hours() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  opens time := (select value #>> '{}' from public.settings where key = 'laundry.opens')::time;
  closes time := (select value #>> '{}' from public.settings where key = 'laundry.closes')::time;
  tz text := (select value #>> '{}' from public.settings where key = 'college.timezone');
  ahead int := (select (value #>> '{}')::int from public.settings where key = 'laundry.max_days_ahead');
  most int := (select (value #>> '{}')::int from public.settings where key = 'laundry.max_future_bookings');
begin
  if opens is null or closes is null or new.starts_at < opens or new.ends_at > closes then
    raise exception 'Laundry is open from % to %', to_char(opens, 'HH24:MI'), to_char(closes, 'HH24:MI')
      using errcode = 'check_violation';
  end if;
  if auth.uid() is not null and not private.is_kind('housekeeping') then
    if ((new.on_date + new.starts_at) at time zone tz) <= now() then
      raise exception 'That slot has already started' using errcode = 'check_violation';
    end if;
    if ahead is null or new.on_date > private.college_today() + ahead then
      raise exception 'Laundry can be booked up to % days ahead', ahead using errcode = 'check_violation';
    end if;
    if most is null or (
      select count(*) from public.laundry_bookings b
      where b.person_id = new.person_id and ((b.on_date + b.ends_at) at time zone tz) > now()
    ) >= most then
      raise exception 'You can hold at most % upcoming laundry bookings', most using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- People who have left (finding 7). Housekeeping and the cook stop seeing their private details
-- and dietary codes; the office keeps them for the retention period. Deactivation also clears
-- what she held in the future: duties, laundry slots, guests waiting, and her devices.
-- ---------------------------------------------------------------------------

create function private.person_active(person uuid) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select p.active from public.people p where p.id = person), false);
$$;

drop policy "self, office and housekeeping read private details" on public.person_details;
create policy "self, office and housekeeping read private details" on public.person_details for select to authenticated
  using (
    person_id = (select private.my_person())
    or private.is_kind('admin')
    or (private.is_kind('housekeeping') and private.person_active(person_id))
  );

drop policy "own, kitchen and office read dietary codes" on public.person_diets;
create policy "own, kitchen and office read dietary codes" on public.person_diets for select to authenticated
  using (
    person_id = (select private.my_person())
    or private.is_kind('admin')
    or (private.is_kind('housekeeping', 'cook') and private.person_active(person_id))
  );

create function private.offboard() returns trigger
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
  return new;
end;
$$;

create trigger people_offboard after update of active on public.people
  for each row when (old.active and not new.active)
  execute function private.offboard();

-- ---------------------------------------------------------------------------
-- Events and notices (finding 8).
-- ---------------------------------------------------------------------------

drop policy "committee and office put on events" on public.events;
create policy "committee and office put on events" on public.events for insert to authenticated
  with check (private.is_kind('committee', 'admin') and source = 'app' and created_by = auth.uid());
-- The office edits any event put on in the app; the committee edits its own.
create policy "the office and the author edit events" on public.events for update to authenticated
  using (source = 'app' and (private.is_kind('admin') or (private.is_kind('committee') and created_by = auth.uid())))
  with check (source = 'app' and (private.is_kind('admin') or (private.is_kind('committee') and created_by = auth.uid())));
create policy "the office and the author remove events" on public.events for delete to authenticated
  using (source = 'app' and (private.is_kind('admin') or (private.is_kind('committee') and created_by = auth.uid())));

-- Mandatory expiry means a real one: at most a year after publishing.
alter table public.notices
  add constraint notices_expire_within_a_year check (expires_at <= published_at + interval '366 days');

-- ---------------------------------------------------------------------------
-- Photos (finding 9): a person submits files from her own folder only.
-- ---------------------------------------------------------------------------

alter table public.photo_queue
  add constraint photo_queue_own_folder check (storage_path like person_id::text || '/%');

-- ---------------------------------------------------------------------------
-- Audit log (finding 10): append only against TRUNCATE too.
-- ---------------------------------------------------------------------------

revoke truncate on public.audit_log from anon, authenticated, service_role;

create function private.audit_log_no_truncate() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'audit_log is append only' using errcode = 'insufficient_privilege';
end;
$$;

create trigger audit_log_no_truncate before truncate on public.audit_log
  for each statement execute function private.audit_log_no_truncate();

-- ---------------------------------------------------------------------------
-- Who can call what.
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
