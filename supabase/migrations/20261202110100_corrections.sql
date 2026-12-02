-- M1 step 3, migration 2 of 4: corrections to step 2.
-- Sources: management notes "App MVP Changes" p.3 ("Requests: feedback meals and broken things"
-- for housekeeping), prototype v4.2 request types, guest form and dietary chips.

-- ---------------------------------------------------------------------------
-- Request routing, fixed by kind.
--   broken, guest, meal_feedback  -> housekeeping
--   car, other                    -> office (admin); the car is claimed by the dean role
--   cover                         -> office, or housekeeping for kitchen shifts
--   message                       -> either (a resident to the office, housekeeping to a resident)
-- ---------------------------------------------------------------------------

alter table public.requests
  add constraint requests_broken_goes_to_housekeeping
    check (kind <> 'broken' or route_to = 'housekeeping'),
  add constraint requests_car_and_other_go_to_the_office
    check (kind not in ('car', 'other') or route_to = 'admin');

-- ---------------------------------------------------------------------------
-- Guest names. The prototype records who the guest is; the kitchen and housekeeping need it.
-- A guest is not a member: doc 19 must say the app holds the guest's name.
-- ---------------------------------------------------------------------------

alter table public.guest_meals
  add column guest_names text check (guest_names is null or length(trim(guest_names)) between 1 and 200);

-- ---------------------------------------------------------------------------
-- Dietary labels: a closed list of five codes instead of free text.
-- The table is empty everywhere (no data before M5), so the conversion is safe.
-- ---------------------------------------------------------------------------

alter table public.person_diets drop constraint person_diets_label_check;
alter table public.person_diets rename column label to diet;
alter table public.person_diets alter column diet type public.diet_code using diet::public.diet_code;

comment on table public.person_diets is
  'Kitchen code only, from a closed list. Never a reason, medical or religious. Not visible to other residents.';
