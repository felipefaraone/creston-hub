-- M4 block A: the house for residents.
--
-- 1. The birthday cake (003 §5): one named person per cake (principle 2). A resident takes the
--    cake for someone's next birthday herself, or gives up her own; the office can put anyone on
--    it from the roster. A cake is a published assignment of type `cake` about the birthday girl.
-- 2. Notices tell the house when published: `important_notice` (always on) or `notice`
--    (optional), never to the author, never to someone who has left (doc 16).
-- 3. Diary reminder (optional kind): the evening before an event she said yes to, from the same
--    time as the duty reminder.
-- 4. Nobody is told about a duty she put on herself (the cake).

-- ---------------------------------------------------------------------------
-- 1. The cake.
-- ---------------------------------------------------------------------------

-- The next birthday from today, by the college clock. 29 February is kept on 28 February in a
-- year without it.
create function private.next_birthday(person uuid) returns date
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  d smallint;
  m smallint;
  today date := private.college_today();
  y int := extract(year from today)::int;
  candidate date;
begin
  select p.birthday_day, p.birthday_month into d, m from public.people p where p.id = person;
  if d is null then
    return null;
  end if;
  for i in 0..1 loop
    candidate := make_date(y + i, m, case
      when m = 2 and d = 29 and not ((y + i) % 4 = 0 and ((y + i) % 100 <> 0 or (y + i) % 400 = 0)) then 28
      else d end);
    if candidate >= today then
      return candidate;
    end if;
  end loop;
  return null;
end;
$$;

create function public.take_cake(birthday_person uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := private.my_person();
  on_day date;
  cake uuid := (select id from public.duty_types where key = 'cake');
  made uuid;
begin
  if not private.is_kind('resident') or me is null or not private.person_active(me) then
    raise exception 'Only a resident can take a cake' using errcode = 'insufficient_privilege';
  end if;
  if birthday_person = me then
    raise exception 'Someone else does your cake' using errcode = 'check_violation';
  end if;
  if not private.person_active(birthday_person) then
    raise exception 'She is no longer in the house' using errcode = 'check_violation';
  end if;
  on_day := private.next_birthday(birthday_person);
  if on_day is null then
    raise exception 'Her birthday is not on file' using errcode = 'check_violation';
  end if;
  -- One person per cake.
  perform 1 from public.people where id = birthday_person for update;
  if exists (
    select 1 from public.assignments a
    where a.duty_type_id = cake and a.about_person_id = birthday_person and a.on_date = on_day
  ) then
    raise exception 'Someone already has that cake' using errcode = 'check_violation';
  end if;
  insert into public.assignments (duty_type_id, person_id, on_date, about_person_id, published_at, created_by)
  values (cake, me, on_day, birthday_person, now(), auth.uid())
  returning id into made;
  return made;
end;
$$;

create function public.give_up_cake(assignment uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.assignments a
  using public.duty_types d
  where a.id = assignment and d.id = a.duty_type_id and d.key = 'cake'
    and a.person_id = private.my_person() and private.is_kind('resident')
    and a.on_date >= private.college_today();
  if not found then
    raise exception 'That is not your cake' using errcode = 'insufficient_privilege';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Nobody is told about a duty she arranged herself. Same function as migration 17, with one
-- guard at the top.
-- ---------------------------------------------------------------------------

create function private.self_arranged(person uuid) returns boolean
language sql
stable
set search_path = ''
as $$
  select auth.uid() is not null and person = private.my_person();
$$;

create or replace function private.notify_person(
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
    -- Her own action never tells her (she put herself on the cake). Confirmations of cover are
    -- made by staff, so they still reach both residents.
    and not (kind_ = 'roster_changed' and private.self_arranged(person))
    and not exists (
      select 1 from public.notification_prefs p
      where p.account_id = r.account_id and p.kind = kind_ and not p.enabled
    )
  on conflict (account_id, dedup_key) where dedup_key is not null do nothing;
$$;

-- ---------------------------------------------------------------------------
-- 2. Notices.
-- ---------------------------------------------------------------------------

create function private.tell_house_of_notice() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  tz text := (select value #>> '{}' from public.settings where key = 'college.timezone');
  author text := coalesce((
    select coalesce(nullif(trim(p.nickname), ''), split_part(p.full_name, ' ', 1))
    from public.accounts a join public.people p on p.id = a.person_id where a.id = new.created_by
  ), 'House Committee');
  kind_ public.notification_kind := case when new.important then 'important_notice' else 'notice' end;
begin
  if new.published_at > now() then
    return null;
  end if;
  insert into public.notifications (account_id, kind, title, body, link_path, dedup_key)
  select r.account_id, kind_, new.title,
    'Posted by ' || author || '. Comes down ' || to_char(new.expires_at at time zone tz, 'FMDy FMDD FMMon') || '.',
    '/today', 'notice:' || new.id
  from private.reachable_accounts() r
  where r.account_id is distinct from new.created_by
    and not exists (
      select 1 from public.notification_prefs p
      where p.account_id = r.account_id and p.kind = kind_ and not p.enabled
    )
  on conflict (account_id, dedup_key) where dedup_key is not null do nothing;
  return null;
end;
$$;

create trigger notices_tell_house after insert on public.notices
  for each row execute function private.tell_house_of_notice();

-- ---------------------------------------------------------------------------
-- 3. Diary reminder.
-- ---------------------------------------------------------------------------

create function private.queue_diary_reminders(at_time timestamptz default now())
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

  insert into public.notifications (account_id, kind, title, body, link_path, dedup_key)
  select r.account_id, 'diary_reminder', e.title || ' tomorrow',
    'At ' || lower(to_char(e.starts_at at time zone tz, 'FMHH12:MIam')) || coalesce(', ' || e.location, '') || '.',
    '/diary', 'diary:' || e.id
  from public.events e
  join public.rsvps v on v.event_id = e.id and v.response = 'yes'
  join private.reachable_accounts() r on r.person_id = v.person_id
  where (e.starts_at at time zone tz)::date = tomorrow
    and not exists (
      select 1 from public.notification_prefs p
      where p.account_id = r.account_id and p.kind = 'diary_reminder' and not p.enabled
    )
  on conflict (account_id, dedup_key) where dedup_key is not null do nothing;

  get diagnostics queued = row_count;
  return queued;
end;
$$;

select cron.schedule('diary-reminders', '*/5 * * * *', $$select private.queue_diary_reminders()$$);

-- ---------------------------------------------------------------------------
-- Who can call what.
-- ---------------------------------------------------------------------------

revoke all on function public.take_cake(uuid), public.give_up_cake(uuid) from public, anon;
grant execute on function public.take_cake(uuid), public.give_up_cake(uuid) to authenticated;

revoke all on function
  private.next_birthday(uuid),
  private.self_arranged(uuid),
  private.tell_house_of_notice(),
  private.queue_diary_reminders(timestamptz)
  from public, anon, authenticated;
