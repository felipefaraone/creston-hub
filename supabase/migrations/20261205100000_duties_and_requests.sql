-- M3 item 1: duties and requests in the database.
--
-- 1. Cover (003 §3): a resident asks, another resident offers, whoever confirms that duty
--    confirms (the office; housekeeping for kitchen shifts). The duty stays the asker's until
--    then. Offering and confirming are functions, because the offerer is not the asker and the
--    duty moves to someone else in the same step.
-- 2. Notifications for duties and requests (doc 16): roster published or changed, duty
--    tomorrow, cover requested, cover confirmed, reply to a request. Written by triggers and a
--    job, because nobody can write another person's notifications (doc 15 part 2). Recipients
--    through private.reachable_accounts(), so someone who has left is never written to.
--    Delivery to the phone arrives with push in M5.
-- 3. Review L3 (M2): housekeeping and the cook stop reading meal rows of people who have left.

-- ---------------------------------------------------------------------------
-- Helpers for the words in notifications.
-- ---------------------------------------------------------------------------

-- "9am", "9:30am", "midnight".
create function private.clock_words(t time)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when t is null then null
    when t = '00:00' then 'midnight'
    else to_char(t, 'FMHH12') || case when extract(minute from t) = 0 then '' else to_char(t, ':MI') end
      || lower(to_char(t, 'AM'))
  end;
$$;

-- "Reception, Monday 8 March, 10am to 11am". Night phone and other untimed duties have no time.
create function private.duty_words(duty uuid, with_day boolean default true)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select d.name
    || case when with_day then ', ' || to_char(a.on_date, 'FMDay FMDD FMMonth') else '' end
    || case
         when a.starts_at is null then ''
         when a.ends_at is null then ', ' || private.clock_words(a.starts_at)
         else ', ' || private.clock_words(a.starts_at) || ' to ' || private.clock_words(a.ends_at)
       end
  from public.assignments a
  join public.duty_types d on d.id = a.duty_type_id
  where a.id = duty;
$$;

-- "Reception, Monday 8 March", for a duty that no longer exists as it was.
create function private.duty_day_words(duty_type uuid, on_date date)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select d.name || ', ' || to_char(on_date, 'FMDay FMDD FMMonth') from public.duty_types d where d.id = duty_type;
$$;

-- One notification to whoever holds this person's account, if she is still here and has not
-- switched this kind off. Only the three optional kinds can be switched off (doc 15 part 5).
create function private.notify_person(
  person uuid,
  kind_ public.notification_kind,
  title text,
  body text,
  link text,
  dedup text default null
) returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (account_id, kind, title, body, link_path, dedup_key)
  select r.account_id, kind_, title, body, link, dedup
  from private.reachable_accounts() r
  where r.person_id = person
    and not exists (
      select 1 from public.notification_prefs p
      where p.account_id = r.account_id and p.kind = kind_ and not p.enabled
    )
  on conflict (account_id, dedup_key) where dedup_key is not null do nothing;
$$;

create function private.notify_account(
  account uuid,
  kind_ public.notification_kind,
  title text,
  body text,
  link text
) returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (account_id, kind, title, body, link_path)
  select r.account_id, kind_, title, body, link
  from private.reachable_accounts() r
  where r.account_id = account
    and not exists (
      select 1 from public.notification_prefs p
      where p.account_id = r.account_id and p.kind = kind_ and not p.enabled
    );
$$;

-- ---------------------------------------------------------------------------
-- 1. Cover.
-- ---------------------------------------------------------------------------

-- The resident who offered keeps seeing the request until it closes, so she knows it went
-- through. She is not part of the conversation, which stays between the asker and staff.
drop policy "who can see a request" on public.requests;
create policy "who can see a request" on public.requests for select to authenticated
  using (
    (select private.my_kind()) is not null
    and (
      created_by = auth.uid()
      or about_person_id = (select private.my_person())
      or private.is_kind('admin')
      or (private.is_kind('housekeeping') and route_to = 'housekeeping')
      or (private.is_kind('resident') and kind = 'cover' and status = 'open')
      or (kind = 'cover' and covered_by_person_id = (select private.my_person()))
    )
  );

-- The request guard gains two moves it did not allow before:
-- an offer (open to offered, by a resident who is not the asker, naming herself), which only
-- offer_cover can make because no rule lets her update someone else's request; and a cover
-- marked done only once its duty belongs to the person who offered.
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
  if new.kind = 'cover' and new.status = 'done' and old.status <> 'done'
     and not exists (
       select 1 from public.assignments a
       where a.id = new.assignment_id and a.person_id = new.covered_by_person_id
     ) then
    raise exception 'Cover is confirmed with confirm_cover, which moves the duty' using errcode = 'check_violation';
  end if;
  if private.is_kind('admin')
     or (private.is_kind('housekeeping') and old.route_to = 'housekeeping') then
    return new;
  end if;
  if old.kind = 'cover' and old.status = 'open' and new.status = 'offered'
     and old.created_by <> auth.uid()
     and private.is_kind('resident')
     and new.covered_by_person_id = private.my_person()
     and private.only_changed(to_jsonb(old), to_jsonb(new), array['status', 'covered_by_person_id', 'updated_at']) then
    return new;
  end if;
  if old.created_by = auth.uid() and old.status in ('open', 'offered') and new.status = 'withdrawn'
     and private.only_changed(to_jsonb(old), to_jsonb(new), array['status', 'closed_at', 'updated_at']) then
    new.closed_at := coalesce(new.closed_at, now());
    return new;
  end if;
  raise exception 'You can only withdraw your own request while it is open'
    using errcode = 'insufficient_privilege';
end;
$$;

-- A cover request names its duty, so the asker need not type anything (it carries no text).
create or replace function private.route_cover() returns trigger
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
    new.subject := coalesce(nullif(trim(new.subject), ''), 'Cover for ' || private.duty_words(new.assignment_id));
  end if;
  return new;
end;
$$;

-- A resident offers to take another resident's duty. First come, first served: once someone has
-- offered, the request leaves the other residents' view.
create function public.offer_cover(request uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := private.my_person();
  r public.requests;
  duty public.assignments;
begin
  if not private.is_kind('resident') or me is null or not private.person_active(me) then
    raise exception 'Only a resident can offer to cover' using errcode = 'insufficient_privilege';
  end if;

  select * into r from public.requests where id = request for update;
  if r.id is null or r.kind <> 'cover' then
    raise exception 'That cover request no longer exists' using errcode = 'no_data_found';
  end if;
  if r.created_by = auth.uid() then
    raise exception 'You cannot cover your own duty' using errcode = 'check_violation';
  end if;
  if r.status <> 'open' then
    raise exception 'Someone else has already offered' using errcode = 'check_violation';
  end if;

  select * into duty from public.assignments where id = r.assignment_id;
  if duty.on_date < private.college_today() then
    raise exception 'That duty has already happened' using errcode = 'check_violation';
  end if;
  if exists (
    select 1 from public.assignments a
    where a.person_id = me and a.duty_type_id = duty.duty_type_id and a.on_date = duty.on_date
      and a.starts_at is not distinct from duty.starts_at
  ) then
    raise exception 'You already have that duty' using errcode = 'check_violation';
  end if;

  update public.requests set status = 'offered', covered_by_person_id = me where id = request;
end;
$$;

-- Whoever confirms that duty confirms the cover: the duty moves to the person who offered, the
-- request is done, and both residents are told.
create function public.confirm_cover(request uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.requests;
  duty public.assignments;
  words text;
  asker_person uuid;
begin
  select * into r from public.requests where id = request for update;
  if r.id is null or r.kind <> 'cover' then
    raise exception 'That cover request no longer exists' using errcode = 'no_data_found';
  end if;
  if not (private.is_kind('admin') or (private.is_kind('housekeeping') and r.route_to = 'housekeeping')) then
    raise exception 'Only whoever writes that roster can confirm cover' using errcode = 'insufficient_privilege';
  end if;
  if r.status not in ('offered', 'claimed') or r.covered_by_person_id is null then
    raise exception 'Nobody has offered to cover yet' using errcode = 'check_violation';
  end if;
  if not private.person_active(r.covered_by_person_id) then
    raise exception 'The person who offered has left the college' using errcode = 'check_violation';
  end if;

  select * into duty from public.assignments where id = r.assignment_id for update;
  if duty.on_date < private.college_today() then
    raise exception 'That duty has already happened' using errcode = 'check_violation';
  end if;
  asker_person := duty.person_id;

  begin
    update public.assignments set person_id = r.covered_by_person_id where id = duty.id;
  exception when unique_violation then
    raise exception 'She already has that duty' using errcode = 'check_violation';
  end;

  update public.requests
  set status = 'done', owner = coalesce(owner, auth.uid()), closed_at = now()
  where id = request;

  words := private.duty_words(duty.id);
  perform private.notify_person(asker_person, 'cover_confirmed', 'Cover confirmed',
    words || '. It is no longer yours.', '/today');
  perform private.notify_person(r.covered_by_person_id, 'cover_confirmed', 'Cover confirmed',
    words || '. It is yours now.', '/today');
end;
$$;

-- Everyone who could cover hears about it, except the asker and anyone who switched it off.
create function private.tell_residents_of_cover_request() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kind <> 'cover' then
    return null;
  end if;
  insert into public.notifications (account_id, kind, title, body, link_path)
  select r.account_id, 'cover_requested', 'Someone needs cover', private.duty_words(new.assignment_id) || '.', '/today'
  from private.reachable_accounts() r
  where r.kind = 'resident'
    and r.account_id <> new.created_by
    and not exists (
      select 1 from public.notification_prefs p
      where p.account_id = r.account_id and p.kind = 'cover_requested' and not p.enabled
    );
  return null;
end;
$$;

create trigger requests_tell_of_cover after insert on public.requests
  for each row execute function private.tell_residents_of_cover_request();

-- ---------------------------------------------------------------------------
-- 2. Roster notifications. Only published duties, only from today on. Publishing a week sends
-- one notification per person, however many of her duties it holds (one publish, one moment).
-- A duty moving to the person who offered to cover is told by confirm_cover, not here.
-- ---------------------------------------------------------------------------

create function private.tell_of_roster_change() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  today date := private.college_today();
begin
  if tg_op = 'DELETE' then
    if old.published_at is not null and old.on_date >= today then
      perform private.notify_person(old.person_id, 'roster_changed', 'A duty was removed',
        private.duty_day_words(old.duty_type_id, old.on_date) || '.', '/today');
    end if;
    return null;
  end if;

  if new.published_at is null then
    -- Taken back to draft: for her, the duty is gone.
    if tg_op = 'UPDATE' and old.published_at is not null and old.on_date >= today then
      perform private.notify_person(old.person_id, 'roster_changed', 'A duty was removed',
        private.duty_day_words(old.duty_type_id, old.on_date) || '.', '/today');
    end if;
    return null;
  end if;

  if tg_op = 'INSERT' or old.published_at is null then
    if new.on_date >= today then
      perform private.notify_person(new.person_id, 'roster_changed', 'Roster published',
        'Your duties are on Today.', '/today',
        'roster_published:' || to_char(new.published_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'));
    end if;
    return null;
  end if;

  if (new.person_id, new.duty_type_id, new.on_date, new.starts_at, new.ends_at)
     is not distinct from (old.person_id, old.duty_type_id, old.on_date, old.starts_at, old.ends_at)
     or (new.on_date < today and old.on_date < today) then
    return null;
  end if;

  if new.person_id <> old.person_id then
    if exists (
      select 1 from public.requests r
      where r.assignment_id = new.id and r.kind = 'cover'
        and r.status in ('offered', 'claimed') and r.covered_by_person_id = new.person_id
    ) then
      return null;
    end if;
    if old.on_date >= today then
      perform private.notify_person(old.person_id, 'roster_changed', 'A duty is no longer yours',
        private.duty_day_words(old.duty_type_id, old.on_date) || '.', '/today');
    end if;
    if new.on_date >= today then
      perform private.notify_person(new.person_id, 'roster_changed', 'You have a new duty',
        private.duty_words(new.id) || '.', '/today');
    end if;
    return null;
  end if;

  perform private.notify_person(new.person_id, 'roster_changed', 'A duty changed',
    'Now ' || private.duty_words(new.id) || '.', '/today');
  return null;
end;
$$;

create trigger assignments_tell_of_change after insert or update or delete on public.assignments
  for each row execute function private.tell_of_roster_change();

-- ---------------------------------------------------------------------------
-- Replies (kind request_reply, always on). The resident is told when staff write in her
-- conversation, close or decline her request, or start a conversation with her. Staff are not
-- notified: their inbox is the list. The text names the request, never the message itself, so
-- nothing she wrote or was told shows on a locked phone once push arrives.
-- ---------------------------------------------------------------------------

create function private.request_label(r public.requests)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case r.kind
    when 'cover' then 'Cover for ' || coalesce(private.duty_words(r.assignment_id), 'a duty')
    else coalesce(nullif(trim(r.subject), ''), case r.kind
      when 'car' then 'Using the car'
      when 'broken' then 'Something broken'
      when 'guest' then 'A guest'
      when 'meal_feedback' then 'A meal'
      else 'Your message'
    end)
  end;
$$;

-- The resident on the other side of a request: the one it is about when staff started it,
-- otherwise the one who asked.
create function private.request_resident_account(r public.requests)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when r.about_person_id is not null
      then (select a.id from public.accounts a where a.person_id = r.about_person_id limit 1)
    else r.created_by
  end;
$$;

create function private.staff_words()
returns text
language sql
stable
set search_path = ''
as $$
  select case when private.is_kind('housekeeping') then 'Housekeeping' else 'The office' end;
$$;

create function private.tell_of_request_reply() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.requests;
  target uuid;
begin
  if auth.uid() is null or not private.is_kind('admin', 'housekeeping') then
    return null;
  end if;

  if tg_table_name = 'request_messages' then
    select * into r from public.requests where id = new.request_id;
    target := private.request_resident_account(r);
    if target is not null and target <> new.author then
      perform private.notify_account(target, 'request_reply', private.staff_words() || ' replied',
        private.request_label(r), '/help');
    end if;
    return null;
  end if;

  if tg_op = 'INSERT' then
    -- Staff starting a conversation with a resident.
    if new.about_person_id is not null then
      perform private.notify_person(new.about_person_id, 'request_reply',
        private.staff_words() || ' sent you a message', private.request_label(new), '/help');
    end if;
    return null;
  end if;

  -- Closed or declined by staff. A confirmed cover has its own notification.
  if new.status is distinct from old.status and new.status in ('done', 'declined')
     and not (new.kind = 'cover' and new.status = 'done') then
    target := private.request_resident_account(new);
    if target is not null and target <> auth.uid() then
      perform private.notify_account(target, 'request_reply',
        case new.status when 'done' then private.staff_words() || ' marked it done'
                        else private.staff_words() || ' declined it' end,
        private.request_label(new), '/help');
    end if;
  end if;
  return null;
end;
$$;

create trigger request_messages_tell_of_reply after insert on public.request_messages
  for each row execute function private.tell_of_request_reply();
create trigger requests_tell_of_reply after insert or update on public.requests
  for each row execute function private.tell_of_request_reply();

-- ---------------------------------------------------------------------------
-- Duty tomorrow (kind duty_tomorrow, always on). Once each evening from the time in settings,
-- one notification per resident with duties tomorrow. A missing time means nobody is reminded:
-- settings fail closed. Assumption [A]: 18:00, editable by admin.
-- ---------------------------------------------------------------------------

insert into public.settings (key, value, description) values
  ('duty.reminder_time', '"18:00"', 'When residents are reminded of tomorrow''s duties. Assumption until Creston confirms.');

create function private.queue_duty_reminders(at_time timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  tz text := (select value #>> '{}' from public.settings where key = 'college.timezone');
  remind jsonb := (select value from public.settings where key = 'duty.reminder_time');
  local_now timestamp;
  tomorrow date;
  queued integer;
begin
  if tz is null or remind is null or jsonb_typeof(remind) <> 'string' then
    return 0;
  end if;
  local_now := at_time at time zone tz;
  if local_now::time < (remind #>> '{}')::time then
    return 0;
  end if;
  tomorrow := local_now::date + 1;

  with due as (
    select r.account_id, a.id, a.starts_at, d.sort, d.name
    from public.assignments a
    join public.duty_types d on d.id = a.duty_type_id
    join private.reachable_accounts() r on r.person_id = a.person_id and r.kind = 'resident'
    where a.on_date = tomorrow and a.published_at is not null
  ),
  grouped as (
    select account_id,
      array_agg(private.duty_words(id, false) order by starts_at nulls last, sort, name) as duties
    from due
    group by account_id
  )
  insert into public.notifications (account_id, kind, title, body, link_path, dedup_key)
  select g.account_id, 'duty_tomorrow',
    private.join_words(g.duties) || ' tomorrow',
    'If you cannot do it, ask for cover on Today.',
    '/today',
    'duty_tomorrow:' || to_char(tomorrow, 'YYYY-MM-DD')
  from grouped g
  on conflict (account_id, dedup_key) where dedup_key is not null do nothing;

  get diagnostics queued = row_count;
  return queued;
end;
$$;

comment on function private.queue_duty_reminders(timestamptz) is
  'Queues tomorrow''s duty reminders once the evening reminder time has passed. Run every five minutes by pg_cron (job duty-reminders).';

select cron.schedule('duty-reminders', '*/5 * * * *', $$select private.queue_duty_reminders()$$);

-- The settings check learns the new key.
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

-- ---------------------------------------------------------------------------
-- 3. Review L3: housekeeping and the cook no longer read or write meal rows of people who have
-- left. The office keeps them for the retention period. Screens already filtered them.
-- ---------------------------------------------------------------------------

drop policy "own, kitchen and office read usual weeks" on public.meal_patterns;
create policy "own, kitchen and office read usual weeks" on public.meal_patterns for select to authenticated
  using (
    person_id = (select private.my_person())
    or private.is_kind('admin')
    or (private.is_kind('housekeeping', 'cook') and private.person_active(person_id))
  );

drop policy "own, office and housekeeping read away dates" on public.absences;
create policy "own, office and housekeeping read away dates" on public.absences for select to authenticated
  using (
    person_id = (select private.my_person())
    or private.is_kind('admin')
    or (private.is_kind('housekeeping') and private.person_active(person_id))
  );

drop policy "own, housekeeping and office read meal marks" on public.meal_overrides;
create policy "own, housekeeping and office read meal marks" on public.meal_overrides for select to authenticated
  using (
    person_id = (select private.my_person())
    or private.is_kind('admin')
    or (private.is_kind('housekeeping') and private.person_active(person_id))
  );
drop policy "own marks, and housekeeping for anyone" on public.meal_overrides;
create policy "own marks, and housekeeping for anyone" on public.meal_overrides for all to authenticated
  using (
    (private.is_kind('resident') and person_id = (select private.my_person()))
    or (private.is_kind('housekeeping') and private.person_active(person_id))
  )
  with check (
    (private.is_kind('resident') and person_id = (select private.my_person()))
    or (private.is_kind('housekeeping') and private.person_active(person_id))
  );

drop policy "host, kitchen and office read guests" on public.guest_meals;
create policy "host, kitchen and office read guests" on public.guest_meals for select to authenticated
  using (
    host_person_id = (select private.my_person())
    or private.is_kind('admin')
    or (private.is_kind('housekeeping', 'cook') and private.person_active(host_person_id))
  );
drop policy "housekeeping handles guests" on public.guest_meals;
create policy "housekeeping handles guests" on public.guest_meals for all to authenticated
  using (private.is_kind('housekeeping') and private.person_active(host_person_id))
  with check (private.is_kind('housekeeping') and private.person_active(host_person_id));

-- ---------------------------------------------------------------------------
-- Who can call what.
-- ---------------------------------------------------------------------------

revoke all on function public.offer_cover(uuid), public.confirm_cover(uuid) from public, anon;
grant execute on function public.offer_cover(uuid), public.confirm_cover(uuid) to authenticated;

revoke all on function
  private.clock_words(time),
  private.duty_words(uuid, boolean),
  private.duty_day_words(uuid, date),
  private.notify_person(uuid, public.notification_kind, text, text, text, text),
  private.notify_account(uuid, public.notification_kind, text, text, text),
  private.tell_residents_of_cover_request(),
  private.tell_of_roster_change(),
  private.request_label(public.requests),
  private.request_resident_account(public.requests),
  private.staff_words(),
  private.tell_of_request_reply(),
  private.queue_duty_reminders(timestamptz)
  from public, anon, authenticated;
