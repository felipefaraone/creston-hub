-- M1 step 3, migration 1 of 4: new values in closed lists, found when checking step 2 against
-- the v4.2 prototype and the management notes (App MVP Changes). Postgres cannot use a new
-- enum value in the same transaction that adds it, so the values come first, on their own.

-- Prototype request type "Something else", routed to the office.
alter type public.request_kind add value if not exists 'other';

-- Cover flow (003 §3): resident asks, the house offers, the office confirms.
-- "offered" is the state between a resident offering and the office confirming.
alter type public.request_status add value if not exists 'offered' after 'open';

-- Dietary labels become a closed list, as in the prototype. A free text label could hold a
-- reason ("coeliac"), which is health detail the app must never store (doc 05 §3).
create type public.diet_code as enum ('gluten_free', 'no_beef', 'no_meat', 'no_pork', 'halal');
