-- M3: a photo on a broken report (doc 11 M3, prototype `Broken`).
--
-- Photos live in a private bucket, `request-photos`, never public. The browser shrinks a photo to
-- a plain JPEG before it leaves the phone, which also drops the location the camera wrote into
-- it. A photo is stored under the folder of the login that sent it, and only the people in that
-- request's conversation can see it: the asker, the office, housekeeping for its inbox
-- (private.can_converse). Someone who has left sees nothing. Nobody can change or remove a photo
-- from the app, and the office cannot hard delete a request that has one.
--
-- Fresh review (M3): removing photos that are no longer needed (orphans from a failed send, and
-- photos of requests past retention, APP 11.2) needs the Storage API, so it is a scheduled Edge
-- Function in M5 with the push work. Uploads are limited here so nothing piles up before then.

insert into storage.buckets (id, name, public) values ('request-photos', 'request-photos', false)
on conflict (id) do update set public = false;

-- Size and type limits, where this storage version has them (the hosted one does).
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'storage' and table_name = 'buckets' and column_name = 'allowed_mime_types'
  ) then
    execute $q$update storage.buckets
      set file_size_limit = 5242880, allowed_mime_types = array['image/jpeg']
      where id = 'request-photos'$q$;
  else
    raise notice 'request-photos: this storage version has no size or type limits';
  end if;
end;
$$;

-- How many photos she has sent in the last day, for the daily limit. Only ever her own count.
create function private.photos_today() returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::int from storage.objects o
  where o.bucket_id = 'request-photos'
    and (storage.foldername(o.name))[1] = auth.uid()::text
    and o.created_at > now() - interval '1 day';
$$;
revoke all on function private.photos_today() from public, anon;
grant execute on function private.photos_today() to authenticated;

create policy "members upload request photos to their own folder" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'request-photos'
    -- Only those who report broken things through Help (review M2).
    and private.is_kind('resident', 'committee')
    and name ~ ('^' || (select auth.uid())::text || '/[0-9a-f-]{36}\.jpg$')
    and (select private.photos_today()) < 10
  );

create policy "a request's photo is for its conversation" on storage.objects for select to authenticated
  using (
    bucket_id = 'request-photos'
    and exists (
      select 1 from public.requests r
      where r.photo_path = objects.name and private.can_converse(r.id)
    )
  );

-- A request's photo is one the asker sent, from her own folder, on a broken report, and it never
-- changes afterwards.
create function private.check_request_photo() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.photo_path is distinct from old.photo_path and auth.uid() is not null then
      raise exception 'A request''s photo cannot change' using errcode = 'insufficient_privilege';
    end if;
    return new;
  end if;
  if new.photo_path is not null and (
    new.kind <> 'broken'
    or new.photo_path !~ ('^' || new.created_by::text || '/[0-9a-f-]{36}\.jpg$')
  ) then
    raise exception 'A photo goes only on a broken report, from your own folder' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger requests_check_photo before insert or update of photo_path on public.requests
  for each row execute function private.check_request_photo();

revoke all on function private.check_request_photo() from public, anon, authenticated;

-- The office cannot hard delete a request with a photo: the photo would stay behind, seen by
-- nobody and removed by nobody (review M1). It closes or declines it instead.
drop policy "admin removes requests" on public.requests;
create policy "admin removes requests" on public.requests for delete to authenticated
  using (private.is_kind('admin') and photo_path is null);
