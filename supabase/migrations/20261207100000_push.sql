-- M5 block A: push notifications (doc 13, doc 16 "To the phone") and photo cleanup (doc 15
-- part 7, doc 05 §6).
--
-- Push: every notification is already a row. Each minute a job asks the Edge Function
-- `send-push` to deliver new rows to the phones that asked for them. The function reads its batch
-- through private.claim_push_batch(), which picks recipients only through
-- private.reachable_accounts(): someone who has left is never reached (doc 15 part 5). A row is
-- claimed once, so a phone never gets the same notification twice. Rows older than an hour are
-- never pushed: a late reminder is worse than none.
--
-- Photos: each night a job asks the Edge Function `clean-photos` to remove photos nobody needs:
-- a photo on no request (a send that failed after the upload), and photos past retention
-- (doc 05 §6: three months after the request closed, and never more than twelve months, whichever
-- comes first [A]). Storage protects its files from SQL deletes, so the removal goes through the
-- Storage API in the function; the database only says which.
--
-- Keys: the push public key lives in settings (every member reads it to subscribe); the push
-- private key and the jobs' shared secret live only in Supabase (function secrets and Vault), set
-- by the one off GitHub workflow "Functions setup". Nothing secret is in the repository or passes
-- through a chat (doc 14).

-- The public key. Empty until the setup workflow has run; empty means no phone can subscribe.
insert into public.settings (key, value, description) values
  ('push.vapid_public_key', '""', 'Web Push public key. Set by the Functions setup workflow. Empty means push is off.')
on conflict (key) do nothing;

create or replace function private.validate_push_key() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.key = 'push.vapid_public_key'
     and (jsonb_typeof(new.value) <> 'string' or (new.value #>> '{}') !~ '^([A-Za-z0-9_-]{80,100})?$') then
    raise exception 'The push key must be a Web Push public key, or empty' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger settings_validate_push_key before insert or update on public.settings
  for each row execute function private.validate_push_key();

-- Who may change it: nobody from the app. Only the setup workflow, as the database owner.
create or replace function private.guard_push_key() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.key = 'push.vapid_public_key' and auth.uid() is not null then
    raise exception 'The push key is set by the Functions setup workflow only' using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

create trigger settings_guard_push_key before update on public.settings
  for each row execute function private.guard_push_key();

-- Push services the function will post to. A row pointing anywhere else is never pushed, so a
-- member cannot make the function call a host of her choosing (fresh review M5).
create function private.is_push_service(endpoint text) returns boolean
language sql
immutable
set search_path = ''
as $$
  select endpoint ~ '^https://(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)/';
$$;

-- What a locked phone may show. The bell keeps the full words; a lock screen never shows text
-- someone typed (doc 16, H5): notice titles and event names and places are replaced by fixed
-- words. Every other kind is already fixed words, or duty type names only the office sets.
create function private.push_words(kind public.notification_kind, title text, body text)
returns table (title text, body text)
language sql
immutable
set search_path = ''
as $$
  select case kind
           when 'important_notice' then 'Important notice'
           when 'notice' then 'New notice'
           when 'diary_reminder' then 'Event tomorrow'
           else title
         end,
         case kind
           when 'important_notice' then 'Open Creston Hub to read it.'
           when 'notice' then 'Open Creston Hub to read it.'
           when 'diary_reminder' then 'Open your diary for the details.'
           else body
         end;
$$;

-- The batch: claims up to 200 new notifications and returns one row per phone to deliver to.
create function private.claim_push_batch()
returns table (
  notification_id uuid,
  subscription_id uuid,
  endpoint text,
  p256dh text,
  auth_key text,
  title text,
  body text,
  link_path text
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  return query
  with due as (
    select n.id
    from public.notifications n
    where n.pushed_at is null
      and n.created_at > now() - interval '1 hour'
    order by n.created_at
    limit 200
    for update skip locked
  ),
  claimed as (
    update public.notifications n
    set pushed_at = now()
    from due
    where n.id = due.id
    returning n.id, n.account_id, n.kind, n.title, n.body, n.link_path
  )
  select c.id, s.id, s.endpoint, s.p256dh, s.auth_key, w.title, w.body, c.link_path
  from claimed c
  join private.reachable_accounts() r on r.account_id = c.account_id
  join public.push_subscriptions s on s.account_id = c.account_id and private.is_push_service(s.endpoint)
  cross join lateral private.push_words(c.kind, c.title, c.body) w;
end;
$$;

-- Turning push on (Profile, This phone). Holding the browser subscription proves the phone is
-- hers now, so a row for the same address from an earlier login on this phone is replaced: a
-- shared or handed down phone never keeps getting someone else's notifications.
create function public.register_my_device(endpoint text, p256dh text, auth_key text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from private.reachable_accounts() r where r.account_id = auth.uid()) then
    raise exception 'Only members of the house can get notifications' using errcode = 'insufficient_privilege';
  end if;
  if not private.is_push_service(endpoint) or length(p256dh) not between 40 and 200
     or length(auth_key) not between 10 and 100 then
    raise exception 'That is not a push subscription' using errcode = 'check_violation';
  end if;
  delete from public.push_subscriptions s where s.endpoint = register_my_device.endpoint;
  insert into public.push_subscriptions (account_id, endpoint, p256dh, auth_key)
  values (auth.uid(), register_my_device.endpoint, register_my_device.p256dh, register_my_device.auth_key);
end;
$$;

revoke all on function public.register_my_device(text, text, text) from public, anon;
grant execute on function public.register_my_device(text, text, text) to authenticated;

-- What the function reports back: phones that answered, and phones that are gone.
create function private.push_report(delivered uuid[], gone uuid[])
returns void
language sql
security definer
set search_path = ''
as $$
  update public.push_subscriptions set last_used_at = now() where id = any(delivered);
  delete from public.push_subscriptions where id = any(gone);
$$;

-- Photos to remove, at most 500 a night. Orphans wait a day, so a send in progress is never
-- touched.
create function private.photos_to_remove()
returns table (name text)
language sql
stable
security definer
set search_path = ''
as $$
  select o.name
  from storage.objects o
  left join public.requests r on r.photo_path = o.name
  where o.bucket_id = 'request-photos'
    and (
      (r.id is null and o.created_at < now() - interval '1 day')
      or r.closed_at < now() - interval '3 months'
      or o.created_at < now() - interval '12 months'
    )
  order by o.created_at
  limit 500;
$$;

-- What the function reports back once the files are gone: the requests forget their photo.
create function private.photos_removed(names text[])
returns void
language sql
security definer
set search_path = ''
as $$
  update public.requests set photo_path = null where photo_path = any(names);
$$;

-- The jobs. Each calls its function only when the setup has put the functions' address and the
-- shared secret in Vault, and only where pg_net exists (hosted Supabase; not the local stand in).
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net with schema extensions;
  end if;
end;
$$;

create function private.call_function(fn text) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  base text;
  secret text;
begin
  if fn not in ('send-push', 'clean-photos') then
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

-- Push only when there is something new, so an idle house costs nothing.
create function private.ask_for_push() returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.notifications where pushed_at is null and created_at > now() - interval '1 hour') then
    perform private.call_function('send-push');
  end if;
end;
$$;

select cron.schedule('push-send', '* * * * *', $$select private.ask_for_push()$$);
-- 16:17 UTC is 3:17am in Sydney in summer, 2:17am in winter: the house is asleep.
select cron.schedule('photo-cleanup', '17 16 * * *', $$select private.call_function('clean-photos')$$);

revoke all on function
  private.validate_push_key(),
  private.guard_push_key(),
  private.is_push_service(text),
  private.push_words(public.notification_kind, text, text),
  private.claim_push_batch(),
  private.push_report(uuid[], uuid[]),
  private.photos_to_remove(),
  private.photos_removed(text[]),
  private.call_function(text),
  private.ask_for_push()
  from public, anon, authenticated;
