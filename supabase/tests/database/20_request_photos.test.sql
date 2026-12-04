-- M3: photos on broken reports. Private bucket, own folder, seen only by the conversation.
-- All rows are invented.
begin;
create extension if not exists pgtap with schema extensions;
select plan(19);

insert into auth.users (id) values
  ('73000000-0000-4000-8000-00000000000a'), ('73000000-0000-4000-8000-00000000000b'),
  ('73000000-0000-4000-8000-00000000000c'), ('73000000-0000-4000-8000-00000000000e'),
  ('73000000-0000-4000-8000-00000000000f'), ('73000000-0000-4000-8000-00000000000d');

-- A reports, B another resident, C the cook, E the office, F housekeeping, D has left.
insert into public.people (id, full_name, active, deactivated_at) values
  ('63000000-0000-4000-8000-00000000000a', 'Test Resident A', true, null),
  ('63000000-0000-4000-8000-00000000000b', 'Test Resident B', true, null),
  ('63000000-0000-4000-8000-00000000000c', 'Test Cook', true, null),
  ('63000000-0000-4000-8000-00000000000e', 'Test Office', true, null),
  ('63000000-0000-4000-8000-00000000000f', 'Test Housekeeping', true, null),
  ('63000000-0000-4000-8000-00000000000d', 'Test Left', false, now());
insert into public.accounts (id, kind, person_id) values
  ('73000000-0000-4000-8000-00000000000a', 'resident', '63000000-0000-4000-8000-00000000000a'),
  ('73000000-0000-4000-8000-00000000000b', 'resident', '63000000-0000-4000-8000-00000000000b'),
  ('73000000-0000-4000-8000-00000000000c', 'cook', '63000000-0000-4000-8000-00000000000c'),
  ('73000000-0000-4000-8000-00000000000e', 'admin', '63000000-0000-4000-8000-00000000000e'),
  ('73000000-0000-4000-8000-00000000000f', 'housekeeping', '63000000-0000-4000-8000-00000000000f'),
  ('73000000-0000-4000-8000-00000000000d', 'resident', '63000000-0000-4000-8000-00000000000d');

create function pg_temp.attempt(account text, stmt text) returns text
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', account, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  execute stmt;
  execute 'reset role';
  return 'allowed';
exception when others then
  execute 'reset role';
  return 'denied';
end;
$$;

create function pg_temp.seen(account text) returns bigint
language plpgsql as $$
declare n bigint;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', account, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from storage.objects where bucket_id = 'request-photos';
  execute 'reset role';
  return n;
end;
$$;

\set photo '73000000-0000-4000-8000-00000000000a/11111111-1111-4111-8111-111111111111.jpg'

select is(
  (select public from storage.buckets where id = 'request-photos'), false,
  'The photo bucket is private'
);

select is(pg_temp.attempt('73000000-0000-4000-8000-00000000000a',
  format($$insert into storage.objects (bucket_id, name) values ('request-photos', %L)$$, :'photo')),
  'allowed', 'A resident uploads a photo into her own folder');
select is(pg_temp.attempt('73000000-0000-4000-8000-00000000000a',
  $$insert into storage.objects (bucket_id, name) values ('request-photos', '73000000-0000-4000-8000-00000000000b/x.jpg')$$),
  'denied', 'Nobody uploads into someone else''s folder');
select is(pg_temp.attempt('73000000-0000-4000-8000-00000000000d',
  $$insert into storage.objects (bucket_id, name) values ('request-photos', '73000000-0000-4000-8000-00000000000d/x.jpg')$$),
  'denied', 'Someone who has left cannot upload');

select pg_temp.attempt('73000000-0000-4000-8000-00000000000b',
  $$insert into storage.objects (bucket_id, name) values ('request-photos', '73000000-0000-4000-8000-00000000000b/33333333-3333-4333-8333-333333333333.jpg')$$);
select is(pg_temp.seen('73000000-0000-4000-8000-00000000000a'), 0::bigint,
  'A photo not on any request is seen by nobody, not even who uploaded it');

select is(pg_temp.attempt('73000000-0000-4000-8000-00000000000a',
  format($$insert into public.requests (id, kind, created_by, route_to, subject, photo_path)
           values ('64000000-0000-4000-8000-000000000001', 'broken', '73000000-0000-4000-8000-00000000000a',
                   'housekeeping', 'Laundry: dryer', %L)$$, :'photo')),
  'allowed', 'She sends a broken report with her photo');

select results_eq(
  $$ select pg_temp.seen(a) from unnest(array[
       '73000000-0000-4000-8000-00000000000a', '73000000-0000-4000-8000-00000000000f',
       '73000000-0000-4000-8000-00000000000e']) as a $$,
  $$ values (1::bigint), (1::bigint), (1::bigint) $$,
  'The asker, housekeeping and the office see that photo, and no photo that is not on a request'
);
select results_eq(
  $$ select pg_temp.seen(a) from unnest(array[
       '73000000-0000-4000-8000-00000000000b', '73000000-0000-4000-8000-00000000000c',
       '73000000-0000-4000-8000-00000000000d']) as a $$,
  $$ values (0::bigint), (0::bigint), (0::bigint) $$,
  'Another resident, the cook and someone who has left do not'
);

select is(pg_temp.attempt('73000000-0000-4000-8000-00000000000b',
  format($$insert into public.requests (kind, created_by, route_to, subject, photo_path)
           values ('broken', '73000000-0000-4000-8000-00000000000b', 'housekeeping', 'Mine', %L)$$, :'photo')),
  'denied', 'Nobody can put someone else''s photo on her own report');
select is(pg_temp.attempt('73000000-0000-4000-8000-00000000000a',
  format($$insert into public.requests (kind, created_by, route_to, subject, photo_path)
           values ('other', '73000000-0000-4000-8000-00000000000a', 'admin', 'Hello', %L)$$,
         '73000000-0000-4000-8000-00000000000a/22222222-2222-4222-8222-222222222222.jpg')),
  'denied', 'A photo goes only on a broken report');
select is(pg_temp.attempt('73000000-0000-4000-8000-00000000000f',
  $$update public.requests set photo_path = null where id = '64000000-0000-4000-8000-000000000001'$$),
  'denied', 'A request''s photo cannot be changed or removed from the app');
select pg_temp.attempt('73000000-0000-4000-8000-00000000000a',
  format($$delete from storage.objects where name = %L$$, :'photo'));
select is((select count(*) from storage.objects where name = :'photo'), 1::bigint,
  'Nobody can delete a photo from the app, not even who sent it');

select is(pg_temp.attempt('73000000-0000-4000-8000-00000000000c',
  $$insert into storage.objects (bucket_id, name) values ('request-photos', '73000000-0000-4000-8000-00000000000c/44444444-4444-4444-8444-444444444444.jpg')$$),
  'denied', 'The cook, who reports nothing through Help, cannot upload');
select is(pg_temp.attempt('73000000-0000-4000-8000-00000000000a',
  $$insert into storage.objects (bucket_id, name) values ('request-photos', '73000000-0000-4000-8000-00000000000a/a/b/anything.exe')$$),
  'denied', 'An upload must be one JPEG named by a fresh id in her own folder');
select is_empty(
  $$ select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects'
     and cmd in ('UPDATE', 'DELETE', 'ALL') and qual like '%request-photos%' $$,
  'No rule lets anyone change, overwrite or delete a photo'
);
select is(pg_temp.attempt('73000000-0000-4000-8000-00000000000e',
  $$delete from public.requests where id = '64000000-0000-4000-8000-000000000001' returning id$$),
  'allowed', 'The office''s delete runs...');
select is((select count(*) from public.requests where id = '64000000-0000-4000-8000-000000000001'), 1::bigint,
  '...but a request with a photo is never hard deleted, so its photo is not left behind');

-- Ten photos a day at most.
insert into storage.objects (bucket_id, name)
select 'request-photos', '73000000-0000-4000-8000-00000000000b/' || gen_random_uuid() || '.jpg' from generate_series(1, 9);
select is(pg_temp.attempt('73000000-0000-4000-8000-00000000000b',
  format($$insert into storage.objects (bucket_id, name) values ('request-photos', %L)$$,
         '73000000-0000-4000-8000-00000000000b/' || gen_random_uuid() || '.jpg')),
  'denied', 'A member can send at most ten photos a day');

update public.people set active = false, deactivated_at = now() where id = '63000000-0000-4000-8000-00000000000a';
select is(pg_temp.seen('73000000-0000-4000-8000-00000000000a'), 0::bigint,
  'Once the asker herself has left, she no longer sees her photo');

select * from finish();
rollback;
