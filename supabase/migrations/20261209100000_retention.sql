-- Retention (doc 05 §6, APP 11.2): keep personal information only as long as the table in doc 05
-- says, then remove it or, for a person, anonymise her. One job, each night, inside Postgres.
--
-- From doc 05 §6 [C as written there]:
--   notices          deleted 12 months after they came down
--   requests         24 months (closed ones, counted from when they closed; their conversation goes with them)
--   event answers    24 months (the event and its answers, counted from the event)
--   audit log        24 months
--   person record    residency + 12 months, then anonymised rather than deleted
--   assignments      current term + 2 terms, read as 12 months [A]
-- Not in doc 05, decided here [A] (doc 12, H30): meal marks, usual weeks, away dates and guests
-- 12 months (guest names belong to people who never joined); chores 12 months after they end;
-- notifications 12 months; laundry bookings 3 months; invitations accepted more than 24 months
-- ago. Photos are already handled by the photo cleanup (migration 21).
--
-- Anonymising someone who left more than 12 months ago: her name becomes "Former member", her
-- nickname, birthday, corridor and photo go; her private details, dietary codes, role tags, room
-- checklist, ticks, meals and away dates are deleted; her sign in is deleted, which removes her
-- login, devices, notifications and switches. Rows that only say a duty or a request existed keep
-- pointing at the anonymised record until their own period ends.

create function private.apply_retention(at_time timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  tz text := coalesce((select value #>> '{}' from public.settings where key = 'college.timezone'), 'Australia/Sydney');
  today date := (at_time at time zone tz)::date;
  year_ago timestamptz := at_time - interval '12 months';
  two_years_ago timestamptz := at_time - interval '24 months';
  leavers uuid[];
  n jsonb := '{}'::jsonb;
  c integer;
begin
  delete from public.notices where expires_at < year_ago;
  get diagnostics c = row_count; n := n || jsonb_build_object('notices', c);

  delete from public.requests where closed_at < two_years_ago;
  get diagnostics c = row_count; n := n || jsonb_build_object('requests', c);

  delete from public.events where coalesce(ends_at, starts_at) < two_years_ago;
  get diagnostics c = row_count; n := n || jsonb_build_object('events', c);

  delete from public.audit_log where at < two_years_ago;
  get diagnostics c = row_count; n := n || jsonb_build_object('audit_log', c);

  delete from public.assignments where on_date < today - 365;
  get diagnostics c = row_count; n := n || jsonb_build_object('assignments', c);

  delete from public.chores where ends_on < today - 365;
  delete from public.meal_overrides where on_date < today - 365;
  delete from public.absences where ends_on < today - 365;
  delete from public.guest_meals where on_date < today - 365;
  -- A usual week version is history once a newer one has applied for a year.
  delete from public.meal_patterns p
  where exists (
    select 1 from public.meal_patterns newer
    where newer.person_id = p.person_id and newer.applies_from_date > p.applies_from_date
      and newer.applies_from_date < today - 365
  );
  delete from public.notifications where created_at < year_ago;
  delete from public.laundry_bookings where on_date < today - 91;
  delete from public.invitations where accepted_at < two_years_ago;

  -- People who left more than twelve months ago and are not anonymised yet.
  select coalesce(array_agg(id), '{}') into leavers
  from public.people
  where not active and deactivated_at < year_ago and full_name <> 'Former member';

  if cardinality(leavers) > 0 then
    delete from public.person_details where person_id = any(leavers);
    delete from public.person_diets where person_id = any(leavers);
    delete from public.person_roles where person_id = any(leavers);
    delete from public.room_checks where person_id = any(leavers);
    delete from public.guide_ticks where person_id = any(leavers);
    delete from public.meal_overrides where person_id = any(leavers);
    delete from public.meal_patterns where person_id = any(leavers);
    delete from public.absences where person_id = any(leavers);
    delete from public.photo_queue where person_id = any(leavers);
    delete from public.invitations where person_id = any(leavers);
    delete from auth.users u
      using public.accounts a
      where a.id = u.id and a.person_id = any(leavers);
    update public.people
      set full_name = 'Former member', nickname = null, birthday_day = null, birthday_month = null,
          corridor_id = null, photo_path = null
      where id = any(leavers);
  end if;
  n := n || jsonb_build_object('anonymised', cardinality(leavers));
  return n;
end;
$$;

revoke all on function private.apply_retention(timestamptz) from public, anon, authenticated;

-- 03:37 UTC is 2:37pm in Sydney in summer: the work is small, the time does not matter, and it
-- stays clear of the other nightly jobs.
select cron.schedule('retention', '37 3 * * *', $$select private.apply_retention()$$);
