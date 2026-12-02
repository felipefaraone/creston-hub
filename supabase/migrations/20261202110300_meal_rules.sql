-- M1 step 3, migration 4 of 4: meal deadlines and the functions that write the usual week and
-- away dates. Meal deadline logic: reviewed by a fresh session before merge (doc 12).
--
-- Rules, from change record 003 §2 and the v4.2 prototype:
--   * A resident changes a meal only while the choice she picks is still open. The old choice
--     does not matter (prototype: each option is disabled once its own deadline passes), so
--     going from packed back to normal lunch before 9am is allowed.
--   * Clearing a mark (back to the usual week) needs the meal's normal deadline still open.
--   * Housekeeping can change any mark at any time (003 §2).
--   * A usual week change takes effect from the first meal where every choice is still open, so
--     no meal that is already closed, even for one variant, is rewritten (S3).
--   * Away clears the meals still open in the range and leaves closed meals counted (003 §2).

create function private.college_today() returns date
language sql
stable
set search_path = ''
as $$
  select (now() at time zone (select value #>> '{}' from public.settings where key = 'college.timezone'))::date;
$$;

create function private.meal_open(on_date date, meal public.meal_kind, variant public.meal_variant default 'normal')
returns boolean
language sql
stable
set search_path = ''
as $$
  select private.meal_closes_at(on_date, meal, variant) > now();
$$;

-- ---------------------------------------------------------------------------
-- Per day marks
-- ---------------------------------------------------------------------------

create function private.meal_override_rules() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.meal_variant;
begin
  -- Jobs and migrations (no signed in user) and housekeeping are not bound by deadlines.
  if auth.uid() is null or private.is_kind('housekeeping') then
    if tg_op <> 'DELETE' then
      new.changed_by := auth.uid();
      new.changed_at := now();
      return new;
    end if;
    return old;
  end if;

  if tg_op = 'DELETE' then
    if not private.meal_open(old.on_date, old.meal, 'normal') then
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

create trigger meal_overrides_rules before insert or update or delete on public.meal_overrides
  for each row execute function private.meal_override_rules();

-- ---------------------------------------------------------------------------
-- Usual week. One call saves the whole week.
-- slots: [{"weekday": 1..7, "meal": "breakfast|lunch|dinner", "variant": "normal|packed|late"}, ...]
-- Returns the start point it applies from.
-- ---------------------------------------------------------------------------

create function public.set_my_usual_week(slots jsonb)
returns table (starts_date date, starts_meal public.meal_kind)
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := case when private.is_kind('resident') then private.my_person() end;
  d date;
  m public.meal_kind;
  found_date date;
  found_meal public.meal_kind;
  pattern uuid;
begin
  if me is null then
    raise exception 'Only an active resident can do this' using errcode = 'insufficient_privilege';
  end if;
  if jsonb_typeof(slots) <> 'array' then
    raise exception 'slots must be a list' using errcode = 'invalid_parameter_value';
  end if;

  -- First meal from today where every choice is still open.
  <<search>>
  for i in 0..3 loop
    d := private.college_today() + i;
    foreach m in array enum_range(null::public.meal_kind) loop
      if private.meal_open(d, m, 'normal')
         and private.meal_open(d, m, case m when 'lunch' then 'packed'::public.meal_variant
                                          when 'dinner' then 'late'::public.meal_variant
                                          else 'normal'::public.meal_variant end) then
        found_date := d;
        found_meal := m;
        exit search;
      end if;
    end loop;
  end loop;

  if found_date is null then
    raise exception 'No open meal found to start from' using errcode = 'check_violation';
  end if;

  -- A version that has not started yet is replaced rather than stacked.
  select p.id into pattern from public.meal_patterns p
  where p.person_id = me and p.applies_from_date = found_date and p.applies_from_meal = found_meal;

  if pattern is null then
    insert into public.meal_patterns (person_id, applies_from_date, applies_from_meal, created_by)
    values (me, found_date, found_meal, auth.uid())
    returning id into pattern;
  else
    delete from public.meal_pattern_slots where pattern_id = pattern;
  end if;

  insert into public.meal_pattern_slots (pattern_id, weekday, meal, variant)
  select pattern, x.weekday, x.meal, x.variant
  from jsonb_to_recordset(slots) as x (weekday smallint, meal public.meal_kind, variant public.meal_variant);

  return query select found_date, found_meal;
end;
$$;

-- ---------------------------------------------------------------------------
-- Away
-- ---------------------------------------------------------------------------

create function public.set_away(starts_on date, ends_on date)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := case when private.is_kind('resident') then private.my_person() end;
  away uuid;
  d date;
  m public.meal_kind;
begin
  if me is null then
    raise exception 'Only an active resident can do this' using errcode = 'insufficient_privilege';
  end if;
  if ends_on < starts_on then
    raise exception 'The return date is before the leaving date' using errcode = 'check_violation';
  end if;
  if starts_on < private.college_today() then
    raise exception 'Away cannot start in the past' using errcode = 'check_violation';
  end if;
  if ends_on - starts_on > 366 then
    raise exception 'Away can be at most a year' using errcode = 'check_violation';
  end if;

  insert into public.absences (person_id, starts_on, ends_on)
  values (me, starts_on, ends_on)
  returning id into away;

  d := starts_on;
  while d <= ends_on loop
    foreach m in array enum_range(null::public.meal_kind) loop
      if private.meal_open(d, m, 'normal') then
        insert into public.meal_overrides (person_id, on_date, meal, eating, variant, absence_id)
        values (me, d, m, false, null, away)
        on conflict (person_id, on_date, meal)
        do update set eating = false, variant = null, absence_id = excluded.absence_id;
      end if;
    end loop;
    d := d + 1;
  end loop;

  return away;
end;
$$;

-- "I am back": open meals in the range return to the usual week; closed meals stay as they were.
create function public.cancel_away(away uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := private.my_person();
begin
  if me is null or not exists (select 1 from public.absences a where a.id = away and a.person_id = me) then
    raise exception 'That away period is not yours' using errcode = 'insufficient_privilege';
  end if;

  delete from public.meal_overrides o
  where o.absence_id = away and private.meal_open(o.on_date, o.meal, 'normal');

  delete from public.absences where id = away;
end;
$$;

-- ---------------------------------------------------------------------------
-- Guests need notice (003 §2: one day, a setting). Housekeeping is exempt.
-- ---------------------------------------------------------------------------

create function private.guest_meal_rules() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  notice int := (select (value #>> '{}')::int from public.settings where key = 'guest.notice_days');
begin
  if auth.uid() is not null and not private.is_kind('housekeeping')
     and new.on_date < private.college_today() + notice then
    raise exception 'Guests need % day(s) notice', notice using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger guest_meals_rules before insert or update on public.guest_meals
  for each row execute function private.guest_meal_rules();

-- ---------------------------------------------------------------------------
-- Laundry: within opening hours (settings), and residents cannot book a slot already past.
-- ---------------------------------------------------------------------------

create or replace function private.laundry_within_hours() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  opens time := (select value #>> '{}' from public.settings where key = 'laundry.opens')::time;
  closes time := (select value #>> '{}' from public.settings where key = 'laundry.closes')::time;
  tz text := (select value #>> '{}' from public.settings where key = 'college.timezone');
begin
  if new.starts_at < opens or new.ends_at > closes then
    raise exception 'Laundry is open from % to %', to_char(opens, 'HH24:MI'), to_char(closes, 'HH24:MI')
      using errcode = 'check_violation';
  end if;
  if auth.uid() is not null and not private.is_kind('housekeeping')
     and ((new.on_date + new.starts_at) at time zone tz) <= now() then
    raise exception 'That slot has already started' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Who can call what. Only these three functions are callable from the browser.
-- ---------------------------------------------------------------------------

revoke all on function public.set_my_usual_week(jsonb), public.set_away(date, date), public.cancel_away(uuid)
  from public, anon;
grant execute on function public.set_my_usual_week(jsonb), public.set_away(date, date), public.cancel_away(uuid)
  to authenticated;

revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function
  private.my_kind(),
  private.my_person(),
  private.is_kind(public.account_kind[]),
  private.duty_key(uuid),
  private.can_converse(uuid)
to authenticated;
