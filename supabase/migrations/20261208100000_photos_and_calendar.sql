-- M5 block B: profile photos with office approval (003 §5, doc 12 M4 "left for later") and the
-- committee's Google Calendar pulled into the diary (J4, H16).
--
-- Profile photos. A member crops her photo on the phone, which sends a plain square JPEG into her
-- own folder of the private bucket `profile-photos` (`<person id>/<fresh id>.jpg`), then asks for
-- it through submit_my_photo. Nothing shows until the office approves it (review_photo). Active
-- members see approved photos of active members; she and the office also see one waiting. A
-- leaver's photo is seen by the office only, and goes with the retention job twelve months after
-- she left (doc 05 §6). She can take her photo down herself at any time (remove_my_photo).
-- Replaced, refused and abandoned files are removed by the nightly cleanup (migration 20).
--
-- Google Calendar. The committee (or the office) gives the calendar's secret address once. It
-- lives in a private table nobody can read from the app, since anyone holding it reads the whole
-- calendar. Each hour the job asks the Edge Function `pull-calendar` to fetch it; the function
-- hands the events to private.calendar_import, which keeps the diary in step: new events in,
-- changed ones updated, cancelled ones out. Imported events stay read only in the app.

-- ---------------------------------------------------------------------------
-- Profile photos
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public) values ('profile-photos', 'profile-photos', false)
on conflict (id) do update set public = false;

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'storage' and table_name = 'buckets' and column_name = 'allowed_mime_types'
  ) then
    execute $q$update storage.buckets
      set file_size_limit = 1048576, allowed_mime_types = array['image/jpeg']
      where id = 'profile-photos'$q$;
  end if;
end;
$$;

-- How many profile photos she sent in the last day. Only ever her own count.
create function private.profile_photos_today() returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::int from storage.objects o
  where o.bucket_id = 'profile-photos'
    and (storage.foldername(o.name))[1] = (select private.my_person())::text
    and o.created_at > now() - interval '1 day';
$$;
revoke all on function private.profile_photos_today() from public, anon;
grant execute on function private.profile_photos_today() to authenticated;

create policy "members upload a profile photo to their own folder" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'profile-photos'
    and (select private.my_person()) is not null
    and name ~ ('^' || (select private.my_person())::text || '/[0-9a-f-]{36}\.jpg$')
    and (select private.profile_photos_today()) < 5
  );

create policy "members see approved photos, she and the office see hers" on storage.objects for select to authenticated
  using (
    bucket_id = 'profile-photos'
    and (select private.my_kind()) is not null
    and (
      exists (select 1 from public.people p where p.photo_path = objects.name and p.active)
      or (storage.foldername(name))[1] = (select private.my_person())::text
      or private.is_kind('admin')
    )
  );

-- Asking for a photo: the file must be hers and already sent. A photo still waiting is replaced.
create function public.submit_my_photo(path text) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := private.my_person();
  queued uuid;
begin
  if me is null then
    raise exception 'Only members of the house can have a photo' using errcode = 'insufficient_privilege';
  end if;
  if path !~ ('^' || me::text || '/[0-9a-f-]{36}\.jpg$')
     or not exists (select 1 from storage.objects o where o.bucket_id = 'profile-photos' and o.name = path) then
    raise exception 'That photo was not sent' using errcode = 'check_violation';
  end if;
  delete from public.photo_queue q where q.person_id = me and q.status = 'pending';
  insert into public.photo_queue (person_id, storage_path) values (me, path) returning id into queued;
  return queued;
end;
$$;

-- The office says yes or no. Yes puts it up at once.
create function public.review_photo(queued uuid, approve boolean) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  q public.photo_queue;
begin
  if not private.is_kind('admin') then
    raise exception 'Only the office reviews photos' using errcode = 'insufficient_privilege';
  end if;
  select * into q from public.photo_queue where id = queued and status = 'pending' for update;
  if q.id is null or not exists (select 1 from public.people p where p.id = q.person_id and p.active) then
    raise exception 'That photo is no longer waiting' using errcode = 'check_violation';
  end if;
  update public.photo_queue
    set status = case when approve then 'approved'::public.photo_status else 'rejected'::public.photo_status end,
        reviewed_by = auth.uid(), reviewed_at = now()
    where id = queued;
  if approve then
    update public.people set photo_path = q.storage_path where id = q.person_id;
  end if;
end;
$$;

-- Her photo is not hers to change directly (guard_people); only remove_my_photo below may clear
-- it, through a flag that lives for its own transaction only.
create or replace function private.guard_people() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and not private.is_kind('admin')
     and not private.only_changed(to_jsonb(old), to_jsonb(new),
                                  array['nickname', 'birthday_day', 'birthday_month', 'updated_at']
                                  || case when current_setting('creston.removing_photo', true) = 'on'
                                          and new.photo_path is null then array['photo_path'] else array[]::text[] end) then
    raise exception 'Only your nickname and birthday can be changed here'
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

-- She takes her photo down, and any photo still waiting, herself. No approval needed to remove.
create function public.remove_my_photo() returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := private.my_person();
begin
  if me is null then
    raise exception 'Only members of the house can have a photo' using errcode = 'insufficient_privilege';
  end if;
  delete from public.photo_queue where person_id = me and status = 'pending';
  perform set_config('creston.removing_photo', 'on', true);
  update public.people set photo_path = null where id = me;
  perform set_config('creston.removing_photo', 'off', true);
end;
$$;

-- A photo is only ever one from her own folder (fresh review B8).
alter table public.people
  add constraint people_photo_from_own_folder check (photo_path is null or photo_path like id::text || '/%');

-- Leaving withdraws a photo still waiting (fresh review B1); her approved photo stays for the
-- retention period, seen by the office only.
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
  delete from public.photo_queue where person_id = new.id and status = 'pending';
  return new;
end;
$$;

-- From now on photos change only through these functions (no direct queue writes).
drop policy "a person submits her own photo" on public.photo_queue;
drop policy "the office reviews photos" on public.photo_queue;
revoke insert, update on public.photo_queue from authenticated;

-- ---------------------------------------------------------------------------
-- Cleanup, both buckets (replaces the request only version of migration 20)
-- ---------------------------------------------------------------------------

drop function private.photos_to_remove();
drop function private.photos_removed(text[]);

create function private.photos_to_remove()
returns table (bucket text, name text)
language sql
stable
security definer
set search_path = ''
as $$
  (
    select o.bucket_id, o.name
    from storage.objects o
    left join public.requests r on r.photo_path = o.name
    where o.bucket_id = 'request-photos'
      and (
        (r.id is null and o.created_at < now() - interval '1 day')
        or r.closed_at < now() - interval '3 months'
        or o.created_at < now() - interval '12 months'
      )
    order by o.created_at
    limit 500
  )
  union all
  (
    -- Profile photos: neither up nor waiting after a day (replaced, refused, abandoned), or the
    -- photo of someone who left more than twelve months ago (doc 05 §6).
    select o.bucket_id, o.name
    from storage.objects o
    left join public.people p on p.photo_path = o.name
    left join public.people owner on owner.id::text = (storage.foldername(o.name))[1]
    where o.bucket_id = 'profile-photos'
      and (
        (p.id is null and o.created_at < now() - interval '1 day'
         and not exists (select 1 from public.photo_queue q where q.storage_path = o.name and q.status = 'pending'))
        -- Anything in the folder of someone who left more than twelve months ago, whatever it is.
        or (not owner.active and owner.deactivated_at < now() - interval '12 months')
      )
    order by o.created_at
    limit 500
  );
$$;

create function private.photos_removed(bucket text, names text[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if bucket = 'request-photos' then
    update public.requests set photo_path = null where photo_path = any(names);
  elsif bucket = 'profile-photos' then
    update public.people set photo_path = null where photo_path = any(names);
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Google Calendar
-- ---------------------------------------------------------------------------

alter table public.events add column all_day boolean not null default false;

-- The calendar's secret address. One row. Never readable from the app.
create table private.calendar_feed (
  id boolean primary key default true check (id),
  url text not null check (url ~ '^https://calendar\.google\.com/calendar/ical/[^/?#\s]+/[^/?#\s]+/basic\.ics$'),
  set_by uuid not null,
  set_at timestamptz not null default now(),
  pulled_at timestamptz,
  pull_result text
);
revoke all on private.calendar_feed from public, anon, authenticated;

-- Giving the address (or clearing it, with null). The committee or the office.
create function public.set_calendar_address(address text) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_kind('committee', 'admin') then
    raise exception 'Only the committee or the office links the calendar' using errcode = 'insufficient_privilege';
  end if;
  if address is null or trim(address) = '' then
    delete from private.calendar_feed;
    -- Unlinking takes the imported events still to come out of the diary.
    delete from public.events where source = 'google' and starts_at > now();
    return;
  end if;
  if trim(address) !~ '^https://calendar\.google\.com/calendar/ical/[^/?#\s]+/[^/?#\s]+/basic\.ics$' then
    raise exception 'That is not a Google Calendar address in iCal format' using errcode = 'check_violation';
  end if;
  insert into private.calendar_feed (url, set_by) values (trim(address), auth.uid())
  on conflict (id) do update set url = excluded.url, set_by = excluded.set_by, set_at = now(),
    pulled_at = null, pull_result = null;
end;
$$;

-- What the screen may know: linked or not, and how the last pull went. Never the address.
create function public.calendar_status()
returns table (linked boolean, pulled_at timestamptz, pull_result text)
language sql
stable
security definer
set search_path = ''
as $$
  select f.id is not null, f.pulled_at, f.pull_result
  from (select 1) one
  left join private.calendar_feed f on true
  where private.is_kind('committee', 'admin');
$$;

-- For the function only.
create function private.calendar_address() returns text
language sql
stable
security definer
set search_path = ''
as $$
  select url from private.calendar_feed;
$$;

-- The function hands over every event from yesterday to 120 days ahead, as
-- [{uid, title, location, details, starts_at, ends_at, all_day}]. When the list is complete,
-- imported events in that window that are no longer there are cancelled ones and leave the diary,
-- with their answers. When the parser had to stop early (a flood of occurrences), nothing is
-- removed: a missing event then means only that it was not read (fresh review B2).
create function private.calendar_import(items jsonb, window_from timestamptz, window_to timestamptz,
                                        complete boolean default true)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
begin
  if jsonb_typeof(items) <> 'array' or jsonb_array_length(items) > 1000 then
    raise exception 'Calendar import must be a list of at most 1000 events';
  end if;

  with incoming as (
    select distinct on (i ->> 'uid')
      i ->> 'uid' as uid,
      left(coalesce(nullif(trim(i ->> 'title'), ''), 'Event'), 120) as title,
      left(nullif(trim(i ->> 'location'), ''), 200) as location,
      left(nullif(trim(i ->> 'details'), ''), 2000) as details,
      (i ->> 'starts_at')::timestamptz as starts_at,
      (i ->> 'ends_at')::timestamptz as ends_at,
      coalesce((i ->> 'all_day')::boolean, false) as all_day
    from jsonb_array_elements(items) i
    where nullif(i ->> 'uid', '') is not null and length(i ->> 'uid') <= 300 and i ->> 'starts_at' is not null
  )
  insert into public.events (title, location, details, starts_at, ends_at, all_day, source, external_uid, created_by)
  select title, location, details, starts_at,
    case when ends_at >= starts_at then ends_at end, all_day, 'google', uid, null
  from incoming
  on conflict (external_uid) do update set
    title = excluded.title, location = excluded.location, details = excluded.details,
    starts_at = excluded.starts_at, ends_at = excluded.ends_at, all_day = excluded.all_day
  where (public.events.title, public.events.location, public.events.details, public.events.starts_at,
         public.events.ends_at, public.events.all_day)
    is distinct from (excluded.title, excluded.location, excluded.details, excluded.starts_at,
                      excluded.ends_at, excluded.all_day);

  if complete then
    delete from public.events e
    where e.source = 'google'
      and e.starts_at >= window_from and e.starts_at < window_to
      and not exists (select 1 from jsonb_array_elements(items) i where i ->> 'uid' = e.external_uid);
  end if;

  update private.calendar_feed set pulled_at = now(),
    pull_result = jsonb_array_length(items) || ' events' || case when complete then '' else ', more not read' end;
  return jsonb_array_length(items);
end;
$$;

-- The function reports a failed fetch in words the screen can show.
create function private.calendar_failed(reason text) returns void
language sql
security definer
set search_path = ''
as $$
  update private.calendar_feed set pulled_at = now(), pull_result = left(reason, 200);
$$;

-- An all day event reminds without a clock time.
create or replace function private.queue_diary_reminders(at_time timestamptz default now())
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
    case when e.all_day then 'All day' else 'At ' || private.clock_words((e.starts_at at time zone tz)::time) end
      || coalesce(', ' || e.location, '') || '.',
    '/diary', 'diary:' || e.id || ':' || tomorrow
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

-- The job caller now reaches three functions.
create or replace function private.call_function(fn text) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  base text;
  secret text;
begin
  if fn not in ('send-push', 'clean-photos', 'pull-calendar') then
    raise exception 'Unknown function %', fn;
  end if;
  if to_regclass('vault.decrypted_secrets') is null or to_regnamespace('net') is null then
    return;
  end if;
  execute $q$select decrypted_secret from vault.decrypted_secrets where name = 'functions_url'$q$ into base;
  execute $q$select decrypted_secret from vault.decrypted_secrets where name = 'jobs_secret'$q$ into secret;
  if base is null or secret is null then
    return;
  end if;
  execute 'select net.http_post(url := $1, headers := $2, body := $3)'
    using base || '/' || fn, jsonb_build_object('Content-Type', 'application/json', 'x-job-secret', secret), '{}'::jsonb;
end;
$$;

-- Pull only when a calendar is linked. At 7 minutes past each hour.
create function private.ask_for_calendar() returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from private.calendar_feed) then
    perform private.call_function('pull-calendar');
  end if;
end;
$$;
select cron.schedule('calendar-pull', '7 * * * *', $$select private.ask_for_calendar()$$);

-- ---------------------------------------------------------------------------
-- Who can call what
-- ---------------------------------------------------------------------------

revoke all on function
  public.submit_my_photo(text), public.review_photo(uuid, boolean), public.remove_my_photo(),
  public.set_calendar_address(text), public.calendar_status()
  from public, anon;
grant execute on function
  public.submit_my_photo(text), public.review_photo(uuid, boolean), public.remove_my_photo(),
  public.set_calendar_address(text), public.calendar_status()
  to authenticated;

revoke all on function
  private.guard_people(),
  private.photos_to_remove(),
  private.photos_removed(text, text[]),
  private.calendar_address(),
  private.calendar_import(jsonb, timestamptz, timestamptz, boolean),
  private.calendar_failed(text),
  private.ask_for_calendar(),
  private.queue_diary_reminders(timestamptz),
  private.call_function(text)
  from public, anon, authenticated;
