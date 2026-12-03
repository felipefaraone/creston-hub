-- M2 item 5: the resident is told when housekeeping changes her meal (003 §2, prototype
-- `HKMealEdit`: "She is told, so there is no argument later").
--
-- One notification per change, kind meal_changed_by_housekeeping (always on, 003 §5), opening
-- Meals. The text names the meal, the day and what she is now down for. Never a room, a dietary
-- code or anyone else (doc 15 part 5). Written by a trigger because housekeeping cannot write
-- another person's notifications (doc 15 part 2). Recipients through private.reachable_accounts(),
-- so someone who has left is never written to. Delivery to the phone arrives with push in M5.

create function private.meal_change_words(on_date date, meal public.meal_kind, eating boolean, variant public.meal_variant)
returns text
language sql
immutable
set search_path = ''
as $$
  select initcap(meal::text) || ' on ' || to_char(on_date, 'FMDay FMDD FMMonth') || ': '
    || case
         when eating is null then 'back to your usual week'
         when not eating then 'not eating'
         when meal = 'lunch' and variant = 'packed' then 'packed lunch'
         when meal = 'dinner' and variant = 'late' then 'late dinner'
         else meal::text
       end
    || '.';
$$;

create function private.tell_resident_of_meal_change() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  row_ public.meal_overrides := case when tg_op = 'DELETE' then old else new end;
  target uuid;
begin
  -- Only a change made by housekeeping. Her own changes, away periods and jobs tell nobody.
  if auth.uid() is null or not private.is_kind('housekeeping') then
    return null;
  end if;
  if tg_op = 'UPDATE' and (new.eating, new.variant) is not distinct from (old.eating, old.variant) then
    return null;
  end if;

  select r.account_id into target
  from private.reachable_accounts() r
  where r.person_id = row_.person_id and r.kind = 'resident';
  if target is null then
    return null;
  end if;

  insert into public.notifications (account_id, kind, title, body, link_path)
  values (
    target,
    'meal_changed_by_housekeeping',
    'Housekeeping changed a meal',
    private.meal_change_words(
      row_.on_date,
      row_.meal,
      case when tg_op = 'DELETE' then null else new.eating end,
      case when tg_op = 'DELETE' then null else new.variant end
    ),
    '/meals'
  );
  return null;
end;
$$;

create trigger meal_overrides_tell_resident after insert or update or delete on public.meal_overrides
  for each row execute function private.tell_resident_of_meal_change();

revoke all on function private.meal_change_words(date, public.meal_kind, boolean, public.meal_variant),
  private.tell_resident_of_meal_change() from public, anon, authenticated;
