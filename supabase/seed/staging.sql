-- Fill staging with invented data, so a tester sees a lived in house (5 Dec 2026).
--
-- STAGING ONLY. Every name, room, birthday and date here is invented; nothing is Creston's
-- (project rule: no real data outside production). Run by the GitHub workflow "Fill staging",
-- which connects to the staging database only. It refuses to run on a database that looks like
-- production (the night phone number is set there, and staging keeps it empty on purpose).
--
-- Dates are relative to today in Sydney, so running it again brings everything up to date. Running
-- again resets the invented rows (their duties, meals, bookings, answers), and keeps everyone's
-- logins: invented people are updated in place, never deleted.
--
-- Test logins: with a tester email such as name@example.com, it invites name+resident@,
-- name+resident2@, name+housekeeping@, name+cook@, name+dean@ (an office login) and
-- name+committee@, each tied to an invented person. Sign in with each address to see each role.

\set ON_ERROR_STOP on
select set_config('seed.tester', :'tester', false);

do $$
declare
  tz text := coalesce((select value #>> '{}' from public.settings where key = 'college.timezone'), 'Australia/Sydney');
  today date := (now() at time zone tz)::date;
  monday date := today - (extract(isodow from today)::int - 1);
  tester text := lower(trim(current_setting('seed.tester', true)));
  local_part text;
  domain text;
  inviter uuid := (select id from public.accounts where kind = 'admin' order by created_at limit 1);
  rec uuid := (select id from public.duty_types where key = 'reception');
  night uuid := (select id from public.duty_types where key = 'night_phone');
  kitchen uuid := (select id from public.duty_types where key = 'kitchen_shift');
  cake uuid := (select id from public.duty_types where key = 'cake');
  residents uuid[];
  r uuid;
  i int;
  d date;
  hours text[] := array['10:00', '11:00', '17:00', '18:00'];
  pat uuid;
  tag text;
  want_kind text;
  pool uuid[];
  addr text;
  acct uuid;
  current_person uuid;
  free_person uuid;
begin
  -- Never on production.
  if coalesce((select value #>> '{}' from public.settings where key = 'night_phone.number'), '') <> '' then
    raise exception 'The night phone number is set: this looks like production. Fill staging stops.';
  end if;
  if (select count(*) from public.people where id::text not like 'de000000-%') > 60 then
    raise exception 'More than 60 real looking people: this looks like production. Fill staging stops.';
  end if;

  -- Corridors.
  insert into public.corridors (id, name, colour, nickname, sort) values
    ('de000000-0000-4000-8000-0000000c0001', 'Ground floor', 'yellow', 'Sunflowers', 1),
    ('de000000-0000-4000-8000-0000000c0002', 'First floor', 'red', 'Poppies', 2),
    ('de000000-0000-4000-8000-0000000c0003', 'Second floor', 'blue', 'Cornflowers', 3)
  on conflict (id) do update set name = excluded.name, colour = excluded.colour, nickname = excluded.nickname;

  -- Twenty invented residents and five invented staff.
  insert into public.people (id, full_name, nickname, corridor_id, birthday_day, birthday_month, active, deactivated_at)
  select ('de000000-0000-4000-8000-0000000001' || lpad(n::text, 2, '0'))::uuid, name, nick,
    ('de000000-0000-4000-8000-0000000c000' || (1 + (n - 1) % 3))::uuid, bd, bm, true, null
  from (values
    (1, 'Ana Torres', null, 14, 3), (2, 'Bea Lindqvist', null, 2, 7), (3, 'Cleo Park', null, 21, 11),
    (4, 'Dana Okafor', null, 9, 1), (5, 'Elle Marchetti', 'Ellie', 30, 5), (6, 'Fern Walsh', null, 17, 8),
    (7, 'Gia Nguyen', null, 5, 10), (8, 'Hana Sato', null, 26, 2), (9, 'Isla Brennan', null, 11, 6),
    (10, 'Jo Kowalski', null, 3, 12), (11, 'Kira Haddad', null, 19, 4), (12, 'Lea Fontaine', null, 8, 9),
    (13, 'Mia Rossi', null, 23, 1), (14, 'Nora Quinn', null, 12, 3), (15, 'Olive Barnes', null, 27, 7),
    (16, 'Pia Andersen', null, 6, 11), (17, 'Rosa Diaz', null, 15, 5), (18, 'Sara Cohen', null, 1, 10),
    (19, 'Tess Murphy', null, 20, 2), (20, 'Uma Patel', null, 29, 6)
  ) as t(n, name, nick, bd, bm)
  on conflict (id) do update set full_name = excluded.full_name, nickname = excluded.nickname,
    corridor_id = excluded.corridor_id, active = true, deactivated_at = null;

  -- One birthday next week, so the cake shows (keeps her month and day in a real calendar).
  update public.people set birthday_day = extract(day from today + 6)::int, birthday_month = extract(month from today + 6)::int
    where id = 'de000000-0000-4000-8000-000000000107';

  insert into public.people (id, full_name, active, deactivated_at) values
    ('de000000-0000-4000-8000-000000000201', 'Dr Clare Holt', true, null),
    ('de000000-0000-4000-8000-000000000202', 'Maeve Arden', true, null),
    ('de000000-0000-4000-8000-000000000203', 'Rita Lowe', true, null),
    ('de000000-0000-4000-8000-000000000204', 'Lena Moss', true, null),
    ('de000000-0000-4000-8000-000000000205', 'Fr Tomas Reyes', true, null),
    -- Second testers' staff (Monica alongside Felipe).
    ('de000000-0000-4000-8000-000000000206', 'Hope Kerr', true, null),
    ('de000000-0000-4000-8000-000000000207', 'Kit Cooper', true, null),
    ('de000000-0000-4000-8000-000000000208', 'June Ellis', true, null),
    -- Third and fourth testers' staff (the dean, and one spare).
    ('de000000-0000-4000-8000-000000000209', 'Ivy Marsh', true, null),
    ('de000000-0000-4000-8000-000000000210', 'Ruth Calder', true, null),
    ('de000000-0000-4000-8000-000000000211', 'Tessa Grove', true, null),
    ('de000000-0000-4000-8000-000000000212', 'Wren Hollis', true, null),
    ('de000000-0000-4000-8000-000000000213', 'Nina Faulk', true, null),
    ('de000000-0000-4000-8000-000000000214', 'Opal Reid', true, null)
  on conflict (id) do update set full_name = excluded.full_name, active = true, deactivated_at = null;

  residents := array(select id from public.people where id::text like 'de000000-0000-4000-8000-0000000001%' order by id);

  -- Private details: invented rooms, no emails or mobiles.
  insert into public.person_details (person_id, room)
  select id, (100 + row_number() over (order by id))::text from unnest(residents) id
  on conflict (person_id) do update set room = excluded.room;

  -- The three tutors share invented contact details with the house (change record 007).
  insert into public.person_details (person_id, email, mobile, share_contact)
  select residents[g], 'tutor' || g || '@example.test', '+614000001' || lpad(g::text, 2, '0'), true
  from generate_series(1, 3) g
  on conflict (person_id) do update
    set email = coalesce(public.person_details.email, excluded.email),
        mobile = excluded.mobile, share_contact = true;

  delete from public.person_diets where person_id = any(residents);
  insert into public.person_diets (person_id, diet) values
    (residents[2], 'gluten_free'), (residents[6], 'halal'), (residents[11], 'no_meat');

  -- Role tags: a tutor per corridor, the dean, receptionist, chaplain.
  delete from public.person_roles where person_id::text like 'de000000-%';
  insert into public.person_roles (person_id, role_id)
  select p, (select id from public.roles where key = k) from (values
    (residents[1], 'tutor'), (residents[2], 'tutor'), (residents[3], 'tutor'),
    ('de000000-0000-4000-8000-000000000201'::uuid, 'dean'),
    ('de000000-0000-4000-8000-000000000202'::uuid, 'receptionist'),
    ('de000000-0000-4000-8000-000000000205'::uuid, 'chaplain')
  ) as t(p, k);

  -- Everything that hangs off the invented people, reset.
  delete from public.assignments where person_id = any(residents);
  delete from public.chores where person_id = any(residents);
  delete from public.meal_overrides where person_id = any(residents);
  delete from public.meal_patterns where person_id = any(residents);
  delete from public.absences where person_id = any(residents);
  delete from public.laundry_bookings where person_id = any(residents);
  delete from public.room_checks where person_id = any(residents);
  delete from public.requests where id::text like 'de000000-%';
  delete from public.events where id::text like 'de000000-%';
  delete from public.notices where id::text like 'de000000-%';
  delete from public.guides where id::text like 'de000000-%';
  delete from public.feasts where id::text like 'de000000-%';

  -- Reception: each resident one fixed weekly hour, this week and next, published.
  for i in 1..20 loop
    for d in select monday + ((i - 1) % 5) union select monday + 7 + ((i - 1) % 5) loop
      insert into public.assignments (duty_type_id, person_id, on_date, starts_at, ends_at, published_at)
      values (rec, residents[i], d, hours[1 + (i - 1) / 5]::time, (hours[1 + (i - 1) / 5]::time + interval '1 hour')::time, now());
    end loop;
  end loop;
  -- Night phone: one resident each night, two weeks. Next week's Saturday left as a draft.
  for i in 0..13 loop
    insert into public.assignments (duty_type_id, person_id, on_date, published_at)
    values (night, residents[1 + (i * 3) % 20], monday + i, case when i = 12 then null else now() end);
  end loop;
  -- Kitchen shifts: two helpers each dinner, two weeks.
  for i in 0..13 loop
    insert into public.assignments (duty_type_id, person_id, on_date, starts_at, published_at) values
      (kitchen, residents[1 + (i * 2) % 20], monday + i, '17:30', now()),
      (kitchen, residents[1 + (i * 2 + 1) % 20], monday + i, '19:30', now());
  end loop;
  -- The cake for next week's birthday, made by someone else.
  insert into public.assignments (duty_type_id, person_id, about_person_id, on_date, published_at)
  values (cake, residents[9], residents[7], today + 6, now());

  -- One chore each for the term.
  insert into public.chores (person_id, title, starts_on, ends_on)
  select residents[g], (array['Common room', 'Kitchen benches', 'Laundry', 'Chapel', 'Front entrance',
                              'Study room', 'Garden path', 'Recycling'])[1 + (g - 1) % 8], today - 30, today + 90
  from generate_series(1, 20) g;

  -- Usual weeks for sixteen residents: everything on weekdays, packed lunch Tue and Thu for some,
  -- late dinner on Wednesdays for others. Four never set one up (they show under "Never set up").
  for i in 1..16 loop
    insert into public.meal_patterns (person_id, applies_from_date, applies_from_meal)
    values (residents[i], today - 14, 'breakfast') returning id into pat;
    insert into public.meal_pattern_slots (pattern_id, weekday, meal, variant)
    select pat, wd, m, case
        when m = 'lunch' and wd in (2, 4) and i % 3 = 0 then 'packed'::public.meal_variant
        when m = 'dinner' and wd = 3 and i % 4 = 0 then 'late'::public.meal_variant
        else 'normal'::public.meal_variant end
    from generate_series(1, 5) wd, unnest(array['breakfast', 'lunch', 'dinner']::public.meal_kind[]) m
    where not (m = 'breakfast' and i % 5 = 0);
  end loop;
  -- A few days that differ from the usual week.
  insert into public.meal_overrides (person_id, on_date, meal, eating, variant) values
    (residents[4], today + 1, 'dinner', false, null),
    (residents[5], today + 1, 'lunch', true, 'packed'),
    (residents[17], today, 'dinner', true, 'normal'),
    (residents[18], today + 1, 'dinner', true, 'late');
  -- Two away next week (marks written as the app would).
  insert into public.absences (id, person_id, starts_on, ends_on) values
    ('de000000-0000-4000-8000-0000000a0001', residents[8], monday + 8, monday + 10),
    ('de000000-0000-4000-8000-0000000a0002', residents[12], monday + 9, monday + 9);
  insert into public.meal_overrides (person_id, on_date, meal, eating, absence_id)
  select a.person_id, gd::date, m, false, a.id
  from public.absences a, generate_series(a.starts_on, a.ends_on, interval '1 day') gd,
       unnest(array['breakfast', 'lunch', 'dinner']::public.meal_kind[]) m
  where a.id::text like 'de000000-%';

  -- A guest tomorrow at dinner, confirmed.
  insert into public.requests (id, kind, status, created_by, route_to, subject, created_at) values
    ('de000000-0000-4000-8000-0000000e0001', 'guest', 'open', null, 'housekeeping', 'Guest for dinner', now() - interval '2 days');
  insert into public.guest_meals (request_id, host_person_id, on_date, meal, guests, guest_names, diet, status)
  values ('de000000-0000-4000-8000-0000000e0001', residents[3], today + 1, 'dinner', 1, 'Test Visitor', 'gluten_free', 'confirmed');

  -- Requests in the inboxes.
  insert into public.requests (id, kind, status, created_by, route_to, subject, body, created_at) values
    ('de000000-0000-4000-8000-0000000e0002', 'broken', 'open', null, 'housekeeping', 'Shower in bathroom 2 will not drain', 'Since this morning.', now() - interval '5 hours'),
    ('de000000-0000-4000-8000-0000000e0003', 'car', 'open', null, 'admin', 'Use of the car, Saturday 10am to 1pm', 'Picking up the retreat supplies.', now() - interval '1 day'),
    ('de000000-0000-4000-8000-0000000e0004', 'meal_feedback', 'open', null, 'housekeeping', 'Feedback on dinner', 'The curry was great. Could we have it again?', now() - interval '3 hours');

  -- Events.
  insert into public.events (id, title, details, location, starts_at, ends_at, rsvp_required, source, all_day) values
    ('de000000-0000-4000-8000-0000000f0001', 'Formal dinner', 'Smart dress. Guests welcome with notice.', 'Dining room',
      ((today + 3) + time '19:00') at time zone tz, ((today + 3) + time '21:30') at time zone tz, true, 'app', false),
    ('de000000-0000-4000-8000-0000000f0002', 'Movie night', null, 'Common room',
      ((today + 5) + time '20:00') at time zone tz, null, false, 'app', false),
    ('de000000-0000-4000-8000-0000000f0003', 'Sunday Mass', null, 'Chapel',
      ((today + (7 - extract(isodow from today)::int)) + time '18:00') at time zone tz, null, false, 'app', false),
    ('de000000-0000-4000-8000-0000000f0004', 'House meeting', 'Agenda on the board.', 'Common room',
      ((today + 9) + time '19:30') at time zone tz, null, true, 'app', false),
    ('de000000-0000-4000-8000-0000000f0005', 'Retreat day', null, 'Off site',
      (today + 20)::timestamp at time zone tz, null, true, 'app', true);
  -- The retreat needs more than a yes: a place to book and pay (outside the app), a date to reply
  -- by and someone to ask (change record 007).
  update public.events
     set details = E'Bus leaves the front gate at 8am, back by 5pm.\nBring a jumper and a water bottle.',
         more_url = 'https://example.test/retreat', more_label = 'Book a place',
         reply_by = today + 14, organiser_id = 'de000000-0000-4000-8000-000000000201'
   where id = 'de000000-0000-4000-8000-0000000f0005';
  insert into public.rsvps (event_id, person_id, response)
  select 'de000000-0000-4000-8000-0000000f0001', residents[g], case when g % 4 = 0 then 'no' else 'yes' end::public.rsvp_response
  from generate_series(1, 12) g;

  -- Notices.
  insert into public.notices (id, title, body, important, published_at, expires_at) values
    ('de000000-0000-4000-8000-0000000b0001', 'Hot water off Thursday morning', 'Plumbers from 8am to 11am. Shower tonight.', true,
      now(), ((today + 4)::timestamp at time zone tz)),
    ('de000000-0000-4000-8000-0000000b0002', 'Library hours change', 'The study room closes at 10pm during exams.', false,
      now(), ((today + 10)::timestamp at time zone tz));

  -- Guides, five of them the settling in list; one past its review date.
  insert into public.guides (id, slug, title, body_md, category, review_due_on, settling_task, sort) values
    ('de000000-0000-4000-8000-0000000d0001', 'test-keys', 'Collect your keys and fob', 'From the office, any weekday.', 'Settling in', today + 120, true, 1),
    ('de000000-0000-4000-8000-0000000d0002', 'test-wifi', 'Get on the wifi', 'Ask the office for the network name.', 'Settling in', today + 120, true, 2),
    ('de000000-0000-4000-8000-0000000d0003', 'test-tutor', 'Meet your resident tutor', 'She is on your corridor. Say hello in your first week.', 'Settling in', today + 120, true, 3),
    ('de000000-0000-4000-8000-0000000d0004', 'test-fire', 'Walk the fire exits', 'Your tutor shows you the exits and the meeting point.', 'Settling in', today + 120, true, 4),
    ('de000000-0000-4000-8000-0000000d0005', 'test-app', 'Add Creston Hub to your home screen', 'So notifications reach your phone.', 'Settling in', today + 120, true, 5),
    ('de000000-0000-4000-8000-0000000d0006', 'test-laundry', 'Using the laundry', 'Book a slot in House, Laundry. Take your washing out when it ends.', 'House', today + 60, false, 6),
    ('de000000-0000-4000-8000-0000000d0007', 'test-printing', 'Printing', 'The printer is in the study room.', 'House', today - 10, false, 7),
    ('de000000-0000-4000-8000-0000000d0008', 'test-visitors', 'Visitors', 'Visitors sign in at reception and leave by 10pm.', 'House', today + 90, false, 8);

  -- Feast days for the kitchen calendar.
  insert into public.feasts (id, on_date, name) values
    ('de000000-0000-4000-8000-000000001001', today + 8, 'Feast day (test)'),
    ('de000000-0000-4000-8000-000000001002', today + 15, 'House birthday (test)');

  -- Laundry tomorrow.
  insert into public.laundry_bookings (person_id, machine, on_date, starts_at, ends_at) values
    (residents[2], 'washer', today + 1, '08:00', '09:00'),
    (residents[6], 'dryer', today + 1, '09:00', '10:30'),
    (residents[10], 'washer', today + 1, '18:00', '19:00');

  -- A move in check started.
  insert into public.room_checks (person_id, kind, checked_on, items, notes)
  values (residents[20], 'move_in', today - 20, '[]'::jsonb, null);

  -- Test logins, each tied to its own invented person. Every person has at most one login, so
  -- each tester gets the next free invented people: Felipe and Monica can both test, side by side.
  -- A login made by hand before this script existed (pointing at a person with no corridor,
  -- duties or meals) is moved onto a free invented person. Only the tester's + addresses.
  if tester <> '' then
    if tester !~ '^[a-z0-9._%-]+@[a-z0-9.-]+\.[a-z]{2,}$' or position('+' in tester) > 0 then
      raise exception 'The tester email must be a plain address like name@example.com';
    end if;
    if inviter is null then
      raise exception 'Make the first office account first (doc 12, step 4)';
    end if;
    local_part := split_part(tester, '@', 1);
    domain := split_part(tester, '@', 2);
    for tag, want_kind, pool in
      select * from (values
        ('resident', 'resident', residents),
        ('resident2', 'resident', residents),
        ('housekeeping', 'housekeeping', array['de000000-0000-4000-8000-000000000203', 'de000000-0000-4000-8000-000000000206', 'de000000-0000-4000-8000-000000000209', 'de000000-0000-4000-8000-000000000212']::uuid[]),
        ('cook', 'cook', array['de000000-0000-4000-8000-000000000204', 'de000000-0000-4000-8000-000000000207', 'de000000-0000-4000-8000-000000000210', 'de000000-0000-4000-8000-000000000213']::uuid[]),
        ('dean', 'admin', array['de000000-0000-4000-8000-000000000201', 'de000000-0000-4000-8000-000000000208', 'de000000-0000-4000-8000-000000000211', 'de000000-0000-4000-8000-000000000214']::uuid[])
      ) as t(tag, k, pool)
    loop
      addr := local_part || '+' || tag || '@' || domain;
      select a.id, a.person_id into acct, current_person
        from public.accounts a join auth.users u on u.id = a.id where lower(u.email) = addr;
      if acct is null then
        select i.person_id into current_person from public.invitations i
          where lower(i.email) = addr and i.accepted_at is null;
      end if;
      -- Keep her invented person if she has one that nobody else holds.
      if current_person is not null and current_person::text like 'de000000-%'
         and not exists (select 1 from public.accounts o where o.person_id = current_person and o.id is distinct from acct)
         and not exists (select 1 from public.invitations o where o.person_id = current_person
                           and o.accepted_at is null and lower(o.email) <> addr) then
        continue;
      end if;
      -- Otherwise the first invented person of the right kind that nobody holds or is invited as.
      select x into free_person from unnest(pool) with ordinality as q(x, n)
        where not exists (select 1 from public.accounts o where o.person_id = x)
          and not exists (select 1 from public.invitations o where o.person_id = x
                            and o.accepted_at is null and lower(o.email) <> addr)
        order by n limit 1;
      if free_person is null then
        raise notice 'No free invented person for %: skipped', addr;
        continue;
      end if;
      if acct is not null then
        update public.accounts set person_id = free_person where id = acct;
        update public.invitations set person_id = free_person where lower(email) = addr;
      elsif exists (select 1 from public.invitations i where lower(i.email) = addr and i.accepted_at is null) then
        update public.invitations set person_id = free_person where lower(email) = addr and accepted_at is null;
      else
        insert into public.invitations (email, kind, person_id, invited_by)
        values (addr, want_kind::public.account_kind, free_person, inviter);
      end if;
    end loop;
    -- One shared House Committee login for the whole house (003 §1): only the first tester gets it.
    if not exists (select 1 from public.accounts where kind = 'committee')
       and not exists (select 1 from public.invitations where kind = 'committee' and accepted_at is null) then
      insert into public.invitations (email, kind, person_id, invited_by)
      values (local_part || '+committee@' || domain, 'committee', null, inviter);
    end if;
  end if;

  raise notice 'Staging filled for %', today;
end;
$$;
