-- Resident review of 11 December 2026 (change record 007, doc 26).
-- 1. Events say what to do beyond turning up: a link out (to book or pay elsewhere; nothing is
--    paid in the app, hard boundary 2), a reply-by date and who to ask.
-- 2. A guest's dietary code, from the same closed list as residents' (no reason, ever), and an
--    optional note to housekeeping that opens the guest conversation.
-- 3. A member may choose to show her email and mobile to the house. Off unless she turns it on
--    (doc 05 §3, privacy by default). Only people who chose it are ever shown.

-- ---------------------------------------------------------------------------
-- 1. Events
-- ---------------------------------------------------------------------------

alter table public.events
  add column more_url text
    constraint events_more_url_is_https check (more_url is null or (more_url ~ '^https://[^\s]+$' and length(more_url) <= 500)),
  add column more_label text
    constraint events_more_label_short check (more_label is null or length(trim(more_label)) between 1 and 30),
  add column reply_by date,
  add column organiser_id uuid references public.people (id) on delete set null;

-- ---------------------------------------------------------------------------
-- 2. Guests
-- ---------------------------------------------------------------------------

alter table public.guest_meals add column diet public.diet_code;

drop function public.ask_for_guest(date, public.meal_kind, text);

create function public.ask_for_guest(
  on_date date,
  meal public.meal_kind,
  guest_name text,
  diet public.diet_code default null,
  note text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := case when private.is_kind('resident') then private.my_person() end;
  who text := trim(guest_name);
  said text := nullif(trim(coalesce(note, '')), '');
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
  if said is not null and length(said) > 500 then
    raise exception 'Keep the note short' using errcode = 'check_violation';
  end if;

  insert into public.requests (kind, created_by, route_to, subject, body)
  values ('guest', auth.uid(), 'housekeeping',
          who || ' at ' || meal::text || ', ' || to_char(on_date, 'FMDy FMDD Mon'), said)
  returning id into req;

  insert into public.guest_meals (request_id, host_person_id, on_date, meal, guests, guest_names, diet, status)
  values (req, me, on_date, meal, 1, who, diet, 'requested');

  return req;
end;
$$;

revoke all on function public.ask_for_guest(date, public.meal_kind, text, public.diet_code, text) from public, anon;
grant execute on function public.ask_for_guest(date, public.meal_kind, text, public.diet_code, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Contact shared with the house
-- ---------------------------------------------------------------------------

alter table public.person_details add column share_contact boolean not null default false;

-- She may change her mobile and whether she shares it; nothing else (email is the login).
create or replace function private.guard_person_details() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and not private.is_kind('admin')
     and not private.only_changed(to_jsonb(old), to_jsonb(new), array['mobile', 'share_contact', 'updated_at']) then
    raise exception 'Only your mobile and whether you share it can be changed here'
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

-- What the house may see: email and mobile of active people who chose to share them, to an
-- active member. Room, under 18 and everything else stay private.
create function public.house_contacts()
returns table (person_id uuid, email text, mobile text)
language sql
stable
security definer
set search_path = ''
as $$
  select d.person_id, d.email, d.mobile
  from public.person_details d
  join public.people p on p.id = d.person_id
  where d.share_contact
    and p.active
    and private.my_person() is not null
    and private.person_active(private.my_person());
$$;

revoke all on function public.house_contacts() from public, anon;
grant execute on function public.house_contacts() to authenticated;
