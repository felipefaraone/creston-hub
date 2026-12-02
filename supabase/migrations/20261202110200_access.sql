-- M1 step 3, migration 3 of 4: who can read and write what (doc 15 part 2).
--
-- Principles:
--   * Every rule first asks "is the signed in person an active member?". A deactivated person's
--     helpers return null, so every rule fails for her even with a live session (doc 05 §5).
--   * Permissions follow the account kind (003 §1). Role tags never grant anything.
--   * Change record 08 CH6 [C]: every member reads what the app holds, staff publish, each person
--     writes her own things. Deliberate exceptions, each with its reason, are commented below.
--   * Columns a person may not change on her own row are protected by guard triggers, because
--     row level security cannot restrict columns.
--   * Writes that must respect meal deadlines go through migration 5 (rules and functions).

-- ---------------------------------------------------------------------------
-- Helpers. Security definer so they can read accounts and people without recursion through
-- those tables' own rules. They only ever describe the caller.
-- ---------------------------------------------------------------------------

create function private.my_kind() returns public.account_kind
language sql
stable
security definer
set search_path = ''
as $$
  select a.kind
  from public.accounts a
  left join public.people p on p.id = a.person_id
  where a.id = auth.uid()
    and (a.person_id is null or p.active);
$$;

create function private.my_person() returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select a.person_id
  from public.accounts a
  join public.people p on p.id = a.person_id
  where a.id = auth.uid() and p.active;
$$;

create function private.is_kind(variadic kinds public.account_kind[]) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select private.my_kind()) = any (kinds), false);
$$;

create function private.duty_key(duty uuid) returns text
language sql
stable
security definer
set search_path = ''
as $$
  select key from public.duty_types where id = duty;
$$;

-- Who may take part in a request's conversation: the asker, the person it is about, the office,
-- and housekeeping for its own inbox. Residents who can see another resident's open cover
-- request (to offer) do not see its thread: it may say why she cannot do the duty.
create function private.can_converse(request uuid) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.requests r
    where r.id = request
      and (select private.my_kind()) is not null
      and (
        r.created_by = auth.uid()
        or r.about_person_id = (select private.my_person())
        or (select private.my_kind()) = 'admin'
        or ((select private.my_kind()) = 'housekeeping' and r.route_to = 'housekeeping')
      )
  );
$$;

-- True when only the listed columns differ between two versions of a row.
create function private.only_changed(old_row jsonb, new_row jsonb, allowed text[]) returns boolean
language sql
immutable
set search_path = ''
as $$
  select (old_row - allowed) = (new_row - allowed);
$$;

-- ---------------------------------------------------------------------------
-- Column guards
-- ---------------------------------------------------------------------------

-- people: a person edits her nickname and birthday only (003 §5). Full name is the college
-- record; photo changes go through office approval (photo_queue).
create function private.guard_people() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and not private.is_kind('admin')
     and not private.only_changed(to_jsonb(old), to_jsonb(new),
                                  array['nickname', 'birthday_day', 'birthday_month', 'updated_at']) then
    raise exception 'Only your nickname and birthday can be changed here'
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

create trigger people_guard before update on public.people
  for each row execute function private.guard_people();

-- person_details: a person edits her mobile only. Email is the login (003 §5).
create function private.guard_person_details() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and not private.is_kind('admin')
     and not private.only_changed(to_jsonb(old), to_jsonb(new), array['mobile', 'updated_at']) then
    raise exception 'Only your mobile can be changed here'
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

create trigger person_details_guard before update on public.person_details
  for each row execute function private.guard_person_details();

-- requests: whoever handles a request (the office; housekeeping for its inbox) may change it.
-- Anyone else may only withdraw her own request while it is open or offered (003 §3).
create function private.guard_requests() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null
     or private.is_kind('admin')
     or (private.is_kind('housekeeping') and old.route_to = 'housekeeping' and new.route_to = 'housekeeping') then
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

create trigger requests_guard before update on public.requests
  for each row execute function private.guard_requests();

-- notifications: the reader only marks them read.
create function private.guard_notifications() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null
     and not private.only_changed(to_jsonb(old), to_jsonb(new), array['read_at']) then
    raise exception 'Notifications can only be marked as read'
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

create trigger notifications_guard before update on public.notifications
  for each row execute function private.guard_notifications();

-- ---------------------------------------------------------------------------
-- Rules, table by table. "member" means an active person or the committee login.
-- ---------------------------------------------------------------------------

-- Identity ------------------------------------------------------------------

create policy "members read corridors" on public.corridors for select to authenticated
  using ((select private.my_kind()) is not null);
create policy "admin manages corridors" on public.corridors for all to authenticated
  using (private.is_kind('admin')) with check (private.is_kind('admin'));

-- People who have left disappear from the directory for everyone but the office.
create policy "members read the directory" on public.people for select to authenticated
  using ((select private.my_kind()) is not null and (active or private.is_kind('admin')));
-- Offboarding is deactivation, never deletion (doc 05 §5). Records are anonymised by the
-- retention job after the retention period (doc 05 §6), so no account can delete a person.
create policy "admin adds people" on public.people for insert to authenticated
  with check (private.is_kind('admin'));
create policy "admin edits people" on public.people for update to authenticated
  using (private.is_kind('admin')) with check (private.is_kind('admin'));
create policy "a person edits her own profile" on public.people for update to authenticated
  using (id = (select private.my_person())) with check (id = (select private.my_person()));

-- Exception to CH6 (S1): room, mobile, email and the under 18 flag. Self, office, housekeeping.
create policy "self, office and housekeeping read private details" on public.person_details for select to authenticated
  using (person_id = (select private.my_person()) or private.is_kind('admin', 'housekeeping'));
create policy "admin manages private details" on public.person_details for all to authenticated
  using (private.is_kind('admin')) with check (private.is_kind('admin'));
create policy "a person edits her own mobile" on public.person_details for update to authenticated
  using (person_id = (select private.my_person())) with check (person_id = (select private.my_person()));

create policy "members read role tags" on public.roles for select to authenticated
  using ((select private.my_kind()) is not null);
create policy "admin manages role tags" on public.roles for all to authenticated
  using (private.is_kind('admin')) with check (private.is_kind('admin'));

create policy "members read who carries which tag" on public.person_roles for select to authenticated
  using ((select private.my_kind()) is not null);
create policy "admin assigns role tags" on public.person_roles for all to authenticated
  using (private.is_kind('admin')) with check (private.is_kind('admin'));

-- A login row holds only its kind and which person it belongs to (email stays in Supabase Auth).
-- Members read them so a request or a notice can show who it came from (CH6).
create policy "members read logins" on public.accounts for select to authenticated
  using ((select private.my_kind()) is not null);
create policy "admin manages logins" on public.accounts for all to authenticated
  using (private.is_kind('admin')) with check (private.is_kind('admin'));

-- Duties ----------------------------------------------------------------------

create policy "members read duty types" on public.duty_types for select to authenticated
  using ((select private.my_kind()) is not null);
create policy "admin manages duty types" on public.duty_types for all to authenticated
  using (private.is_kind('admin')) with check (private.is_kind('admin'));

-- Published duties are for everyone. Drafts only for whoever writes that roster.
create policy "members read published duties" on public.assignments for select to authenticated
  using (
    (select private.my_kind()) is not null
    and (
      published_at is not null
      or (private.is_kind('admin') and private.duty_key(duty_type_id) <> 'kitchen_shift')
      or (private.is_kind('housekeeping') and private.duty_key(duty_type_id) = 'kitchen_shift')
    )
  );
-- The office writes every roster except kitchen shifts; housekeeping writes kitchen shifts (003 §3).
create policy "office writes duties" on public.assignments for all to authenticated
  using (private.is_kind('admin') and private.duty_key(duty_type_id) <> 'kitchen_shift')
  with check (private.is_kind('admin') and private.duty_key(duty_type_id) <> 'kitchen_shift');
create policy "housekeeping writes kitchen shifts" on public.assignments for all to authenticated
  using (private.is_kind('housekeeping') and private.duty_key(duty_type_id) = 'kitchen_shift')
  with check (private.is_kind('housekeeping') and private.duty_key(duty_type_id) = 'kitchen_shift');

create policy "members read chores" on public.chores for select to authenticated
  using ((select private.my_kind()) is not null);
create policy "housekeeping sets chores" on public.chores for all to authenticated
  using (private.is_kind('housekeeping')) with check (private.is_kind('housekeeping'));

-- Requests ----------------------------------------------------------------------
-- Exception to CH6: requests hold private conversations with staff. A resident sees her own,
-- those addressed to her, and other residents' open cover requests so she can offer (003 §3).
-- The cook has no inbox and asks nothing through the app (003 §2).

create policy "who can see a request" on public.requests for select to authenticated
  using (
    (select private.my_kind()) is not null
    and (
      created_by = auth.uid()
      or about_person_id = (select private.my_person())
      or private.is_kind('admin')
      or (private.is_kind('housekeeping') and route_to = 'housekeeping')
      or (private.is_kind('resident') and kind = 'cover' and status = 'open')
    )
  );

create policy "members ask" on public.requests for insert to authenticated
  with check (
    private.is_kind('resident', 'admin', 'housekeeping', 'committee')
    and created_by = auth.uid()
    and status = 'open'
    and owner is null
    and closed_at is null
    and covered_by_person_id is null
    -- Only staff address a request to someone else (housekeeping messaging a resident).
    and (about_person_id is null or private.is_kind('admin', 'housekeeping'))
    -- Only a resident asks for cover, and only for her own duty.
    and (
      kind <> 'cover'
      or exists (
        select 1 from public.assignments a
        where a.id = assignment_id and a.person_id = (select private.my_person())
      )
    )
  );

create policy "handlers and askers update requests" on public.requests for update to authenticated
  using (
    private.is_kind('admin')
    or (private.is_kind('housekeeping') and route_to = 'housekeeping')
    or (created_by = auth.uid() and (select private.my_kind()) is not null)
  )
  with check (
    private.is_kind('admin')
    or (private.is_kind('housekeeping') and route_to = 'housekeeping')
    or (created_by = auth.uid() and (select private.my_kind()) is not null)
  );

create policy "admin removes requests" on public.requests for delete to authenticated
  using (private.is_kind('admin'));

create policy "the conversation is for its participants" on public.request_messages for select to authenticated
  using (private.can_converse(request_id));
create policy "participants write in the conversation" on public.request_messages for insert to authenticated
  with check (author = auth.uid() and private.can_converse(request_id));

-- Meals ---------------------------------------------------------------------------
-- Exception to CH6: meals and absences are for the person, the kitchen and housekeeping only.
-- 003 §2 names the cook and housekeeping as the audience; absence patterns are sensitive by
-- context (doc 05 §3). Usual week and away are written through functions (migration 5).

create policy "own, kitchen and office read usual weeks" on public.meal_patterns for select to authenticated
  using (person_id = (select private.my_person()) or private.is_kind('admin', 'housekeeping', 'cook'));

create policy "slots follow their usual week" on public.meal_pattern_slots for select to authenticated
  using (exists (select 1 from public.meal_patterns p where p.id = pattern_id));

create policy "own, office and housekeeping read away dates" on public.absences for select to authenticated
  using (person_id = (select private.my_person()) or private.is_kind('admin', 'housekeeping'));

create policy "own, kitchen and office read meal marks" on public.meal_overrides for select to authenticated
  using (person_id = (select private.my_person()) or private.is_kind('admin', 'housekeeping', 'cook'));
-- A resident marks her own meals; housekeeping can change anyone's (003 §2). The office and
-- the cook read only. Staff do not mark meals for themselves (prototype: residents only).
create policy "own marks, and housekeeping for anyone" on public.meal_overrides for all to authenticated
  using ((private.is_kind('resident') and person_id = (select private.my_person())) or private.is_kind('housekeeping'))
  with check ((private.is_kind('resident') and person_id = (select private.my_person())) or private.is_kind('housekeeping'));

-- Exception to CH6 (S2): dietary codes are health information.
create policy "own, kitchen and office read dietary codes" on public.person_diets for select to authenticated
  using (person_id = (select private.my_person()) or private.is_kind('admin', 'housekeeping', 'cook'));
create policy "admin records dietary codes" on public.person_diets for all to authenticated
  using (private.is_kind('admin')) with check (private.is_kind('admin'));

create policy "host, kitchen and office read guests" on public.guest_meals for select to authenticated
  using (host_person_id = (select private.my_person()) or private.is_kind('admin', 'housekeeping', 'cook'));
create policy "a resident asks for her own guest" on public.guest_meals for insert to authenticated
  with check (
    private.is_kind('resident')
    and host_person_id = (select private.my_person())
    and status = 'requested'
    and exists (
      select 1 from public.requests r
      where r.id = request_id and r.created_by = auth.uid() and r.kind = 'guest'
    )
  );
create policy "the host withdraws a guest still waiting" on public.guest_meals for delete to authenticated
  using (host_person_id = (select private.my_person()) and status = 'requested');
create policy "housekeeping handles guests" on public.guest_meals for all to authenticated
  using (private.is_kind('housekeeping')) with check (private.is_kind('housekeeping'));

-- House and diary -------------------------------------------------------------------

create policy "members read events" on public.events for select to authenticated
  using ((select private.my_kind()) is not null);
-- Imported Google Calendar events are written only by the import job.
create policy "committee and office put on events" on public.events for all to authenticated
  using (private.is_kind('committee', 'admin') and source = 'app')
  with check (private.is_kind('committee', 'admin') and source = 'app');

create policy "members read answers" on public.rsvps for select to authenticated
  using ((select private.my_kind()) is not null);
create policy "a person answers for herself" on public.rsvps for all to authenticated
  using (person_id = (select private.my_person())) with check (person_id = (select private.my_person()));

-- Live notices for everyone; publishers also see drafts and expired ones.
create policy "members read live notices" on public.notices for select to authenticated
  using (
    (select private.my_kind()) is not null
    and (
      (published_at <= now() and expires_at > now())
      or private.is_kind('admin', 'housekeeping', 'committee')
    )
  );
-- Only the office and housekeeping mark a notice important, because important notices reach
-- everyone and cannot be switched off (003 §5).
create policy "office, housekeeping and committee publish" on public.notices for insert to authenticated
  with check (
    private.is_kind('admin', 'housekeeping', 'committee')
    and created_by = auth.uid()
    and (not important or private.is_kind('admin', 'housekeeping'))
  );
create policy "authors and the office edit notices" on public.notices for update to authenticated
  using (created_by = auth.uid() and (select private.my_kind()) is not null or private.is_kind('admin'))
  with check (
    (created_by = auth.uid() and (select private.my_kind()) is not null or private.is_kind('admin'))
    and (not important or private.is_kind('admin', 'housekeeping'))
  );
create policy "authors and the office remove notices" on public.notices for delete to authenticated
  using (created_by = auth.uid() and (select private.my_kind()) is not null or private.is_kind('admin'));

create policy "a reader keeps her own read marks" on public.notice_reads for all to authenticated
  using (account_id = auth.uid() and (select private.my_kind()) is not null)
  with check (account_id = auth.uid() and (select private.my_kind()) is not null);

create policy "members read guides" on public.guides for select to authenticated
  using ((select private.my_kind()) is not null);
create policy "admin writes guides" on public.guides for all to authenticated
  using (private.is_kind('admin')) with check (private.is_kind('admin'));

create policy "own and office read settling in ticks" on public.guide_ticks for select to authenticated
  using (person_id = (select private.my_person()) or private.is_kind('admin'));
-- Settling in is for residents (003 §5).
create policy "a resident ticks her own" on public.guide_ticks for all to authenticated
  using (private.is_kind('resident') and person_id = (select private.my_person()))
  with check (private.is_kind('resident') and person_id = (select private.my_person()));

-- Everyone sees the laundry sheet, with first names, as in the prototype.
create policy "members read the laundry sheet" on public.laundry_bookings for select to authenticated
  using ((select private.my_kind()) is not null);
-- The laundry is the residents' (003 §5); housekeeping can free any slot.
create policy "a resident books for herself" on public.laundry_bookings for insert to authenticated
  with check (private.is_kind('resident') and person_id = (select private.my_person()));
create policy "own bookings, and housekeeping frees any" on public.laundry_bookings for delete to authenticated
  using ((private.is_kind('resident') and person_id = (select private.my_person())) or private.is_kind('housekeeping'));

-- Housekeeping only (003 §5 [C]).
create policy "housekeeping keeps room checklists" on public.room_checks for all to authenticated
  using (private.is_kind('housekeeping')) with check (private.is_kind('housekeeping'));

create policy "members read feast days" on public.feasts for select to authenticated
  using ((select private.my_kind()) is not null);
create policy "housekeeping adds feast days" on public.feasts for all to authenticated
  using (private.is_kind('housekeeping')) with check (private.is_kind('housekeeping'));

-- System ------------------------------------------------------------------------------

create policy "members read settings" on public.settings for select to authenticated
  using ((select private.my_kind()) is not null);
create policy "admin changes settings" on public.settings for update to authenticated
  using (private.is_kind('admin')) with check (private.is_kind('admin'));

create policy "a member reads her own notifications" on public.notifications for select to authenticated
  using (account_id = auth.uid() and (select private.my_kind()) is not null);
create policy "a member marks her own notifications read" on public.notifications for update to authenticated
  using (account_id = auth.uid() and (select private.my_kind()) is not null)
  with check (account_id = auth.uid() and (select private.my_kind()) is not null);

create policy "a member keeps her own switches" on public.notification_prefs for all to authenticated
  using (account_id = auth.uid() and (select private.my_kind()) is not null)
  with check (account_id = auth.uid() and (select private.my_kind()) is not null);

create policy "a member keeps her own devices" on public.push_subscriptions for all to authenticated
  using (account_id = auth.uid() and (select private.my_kind()) is not null)
  with check (account_id = auth.uid() and (select private.my_kind()) is not null);

create policy "own and office read photo requests" on public.photo_queue for select to authenticated
  using (person_id = (select private.my_person()) or private.is_kind('admin'));
create policy "a person submits her own photo" on public.photo_queue for insert to authenticated
  with check (person_id = (select private.my_person()) and status = 'pending' and reviewed_at is null and reviewed_by is null);
create policy "the office reviews photos" on public.photo_queue for update to authenticated
  using (private.is_kind('admin')) with check (private.is_kind('admin'));

create policy "admin reads the audit log" on public.audit_log for select to authenticated
  using (private.is_kind('admin'));

-- ---------------------------------------------------------------------------
-- Grants: exactly the actions some rule allows. The signed out role gets nothing, anywhere.
-- ---------------------------------------------------------------------------

grant select, insert, update on public.people to authenticated;

grant select, insert, update, delete on
  public.corridors, public.person_details, public.roles, public.accounts,
  public.duty_types, public.assignments, public.chores,
  public.meal_overrides, public.guest_meals,
  public.events, public.rsvps, public.notices, public.guides,
  public.room_checks, public.feasts, public.notification_prefs
to authenticated;

grant select, insert, delete on
  public.person_roles, public.person_diets, public.notice_reads, public.guide_ticks,
  public.laundry_bookings, public.push_subscriptions
to authenticated;

grant select, insert, update, delete on public.requests to authenticated;
grant select, insert on public.request_messages, public.photo_queue to authenticated;
grant update on public.photo_queue to authenticated;
grant select, update on public.settings, public.notifications to authenticated;
grant select on public.meal_patterns, public.meal_pattern_slots, public.absences, public.audit_log to authenticated;

-- Policy helpers are evaluated as the caller, so the caller needs to execute them. The private
-- schema is not exposed by the API, so this does not make them callable from the browser.
grant usage on schema private to authenticated;
revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function
  private.my_kind(),
  private.my_person(),
  private.is_kind(public.account_kind[]),
  private.duty_key(uuid),
  private.can_converse(uuid)
to authenticated;
