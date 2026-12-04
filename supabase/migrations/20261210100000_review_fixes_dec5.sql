-- Fixes from the independent review of 5 December 2026 (doc 12, M5 review). Each has a test in
-- supabase/tests/database/25_review_dec5.test.sql that failed before this migration (migration 23).

-- R1 (high). "I am back" failed in the evening: cancel_away detaches the marks of meals already
-- closed from the away period (directly, or through the foreign key when the period is deleted),
-- and the deadline rule refused that update as a change to a closed meal. Detaching changes
-- nothing she eats, so it is let through untouched.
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

  if tg_op = 'UPDATE' and new.absence_id is null and old.absence_id is not null
     and (new.eating, new.variant) is not distinct from (old.eating, old.variant) then
    new.changed_by := old.changed_by;
    new.changed_at := old.changed_at;
    return new;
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

-- R2 (medium). A session signed in with a password counts as nobody (migration 13), yet could
-- register a phone and receive her notifications. Now the same check as everywhere else.
create or replace function public.register_my_device(endpoint text, p256dh text, auth_key text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.my_kind() is null
     or not exists (select 1 from private.reachable_accounts() r where r.account_id = auth.uid()) then
    raise exception 'Only members of the house can get notifications' using errcode = 'insufficient_privilege';
  end if;
  if not private.is_push_service(endpoint) or length(p256dh) not between 40 and 200
     or length(auth_key) not between 10 and 100 then
    raise exception 'That is not a push subscription' using errcode = 'check_violation';
  end if;
  delete from public.push_subscriptions s where s.endpoint = register_my_device.endpoint;
  insert into public.push_subscriptions (account_id, endpoint, p256dh, auth_key)
  values (auth.uid(), register_my_device.endpoint, register_my_device.p256dh, register_my_device.auth_key);
end;
$$;

-- R3 (medium). Guests changed the count after the meal closed: asking for one after the
-- kitchen's deadline, withdrawing one for a meal already closed or past. For a resident, a guest
-- now comes and goes only while the meal is open, as her own marks do. Housekeeping is not bound.
create or replace function private.guest_meal_rules() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  notice int := (select (value #>> '{}')::int from public.settings where key = 'guest.notice_days');
  resident boolean := auth.uid() is not null and not private.is_kind('housekeeping');
begin
  if tg_op = 'DELETE' then
    if resident and not private.meal_open(old.on_date, old.meal, 'normal') then
      raise exception 'This meal has closed' using errcode = 'check_violation';
    end if;
    return old;
  end if;
  if tg_op = 'UPDATE' and (new.on_date, new.meal) is not distinct from (old.on_date, old.meal) then
    return new;
  end if;
  if resident then
    if notice is null then
      raise exception 'Guest notice is not set' using errcode = 'check_violation';
    end if;
    if new.on_date < private.college_today() + notice then
      raise exception 'Guests need % day(s) notice', notice using errcode = 'check_violation';
    end if;
    if not private.meal_open(new.on_date, new.meal, 'normal') then
      raise exception 'This meal has closed' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;

create trigger guest_meals_rules_delete before delete on public.guest_meals
  for each row execute function private.guest_meal_rules();

create or replace function private.guest_follows_request() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kind <> 'guest' or new.status = old.status then
    return null;
  end if;
  if new.status = 'withdrawn' then
    -- Runs the delete rule above as her, so a closed meal refuses the withdrawal.
    delete from public.guest_meals where request_id = new.id;
  elsif new.status = 'declined' then
    update public.guest_meals set status = 'declined' where request_id = new.id;
  end if;
  return null;
end;
$$;

-- R4 (medium). Leaving left a cake about her on someone else's roster (with its reminder) and her
-- answers to events still to come in the head count.
create or replace function private.offboard() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  today date := private.college_today();
begin
  delete from public.assignments where person_id = new.id and on_date >= today;
  delete from public.assignments where about_person_id = new.id and on_date >= today;
  delete from public.rsvps r using public.events e
    where r.event_id = e.id and r.person_id = new.id and e.starts_at >= now();
  delete from public.laundry_bookings where person_id = new.id and on_date >= today;
  delete from public.guest_meals where host_person_id = new.id and status = 'requested' and on_date >= today;
  delete from public.push_subscriptions s using public.accounts a where s.account_id = a.id and a.person_id = new.id;
  delete from public.invitations where person_id = new.id and accepted_at is null;
  delete from public.photo_queue where person_id = new.id and status = 'pending';
  return new;
end;
$$;

-- R5 (low). A reminder time after 23:55 meant nobody was ever reminded.
create or replace function private.validate_setting() returns trigger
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
  elsif new.key in ('laundry.opens', 'laundry.closes', 'duty.reminder_time') then
    if jsonb_typeof(v) <> 'string' or (v #>> '{}') !~ hhmm then
      raise exception 'This setting needs a time like 18:00' using errcode = 'check_violation';
    end if;
    -- The reminder job runs every five minutes and reminds once the evening clock passes this
    -- time: after 23:55 no run would ever fall in the window, before noon it is not "the
    -- evening before" (review, 5 Dec).
    if new.key = 'duty.reminder_time' and (v #>> '{}') not between '12:00' and '23:55' then
      raise exception 'The reminder time must be between 12:00 and 23:55' using errcode = 'check_violation';
    end if;
  elsif new.key in ('laundry.max_days_ahead', 'laundry.max_future_bookings') then
    if not is_int or (v #>> '{}')::int not between 1 and 31 then
      raise exception 'Laundry limits must be a whole number, 1 to 31' using errcode = 'check_violation';
    end if;
  elsif new.key = 'night_phone.number' then
    if jsonb_typeof(v) <> 'string' or (v #>> '{}') !~ '^(|\+?[0-9 ]{8,16})$' then
      raise exception 'The night phone must be a phone number, or empty' using errcode = 'check_violation';
    end if;
  elsif new.key = 'college.timezone' then
    if jsonb_typeof(v) <> 'string' or not exists (select 1 from pg_catalog.pg_timezone_names where name = (v #>> '{}')) then
      raise exception 'Unknown time zone' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function private.meal_override_rules(), private.guest_meal_rules(),
  private.guest_follows_request(), private.offboard(), private.validate_setting()
  from public, anon, authenticated;

-- R6 (doc 05 §5, "rate limiting on request submission"): a member can send at most 20 requests
-- and 100 messages in a day, so a stuck screen or a prank cannot flood the inboxes. Staff are
-- not limited: replying is their job.
create function private.limit_requests() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  sent integer;
begin
  if auth.uid() is null or private.is_kind('admin', 'housekeeping') then
    return new;
  end if;
  if tg_table_name = 'requests' then
    select count(*) into sent from public.requests
      where created_by = auth.uid() and created_at > now() - interval '1 day';
    if sent >= 20 then
      raise exception 'That is a lot of requests today. Try again tomorrow, or talk to the office.'
        using errcode = 'check_violation';
    end if;
  else
    select count(*) into sent from public.request_messages
      where author = auth.uid() and created_at > now() - interval '1 day';
    if sent >= 100 then
      raise exception 'That is a lot of messages today. Try again tomorrow, or talk to the office.'
        using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;

create trigger requests_limit before insert on public.requests
  for each row execute function private.limit_requests();
create trigger request_messages_limit before insert on public.request_messages
  for each row execute function private.limit_requests();

revoke all on function private.limit_requests() from public, anon, authenticated;
