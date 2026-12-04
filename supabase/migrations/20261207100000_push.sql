-- M5 block A: push notifications (doc 13, doc 16 "To the phone").
--
-- Every notification is already a row. Each minute a job asks the Edge Function `send-push` to
-- deliver new rows to the phones that asked for them. The function reads its batch through
-- private.claim_push_batch(), which picks recipients only through private.reachable_accounts():
-- someone who has left is never reached (doc 15 part 5). A row is claimed once, so a phone never
-- gets the same notification twice. Rows older than an hour are never pushed: a late reminder is
-- worse than none.
--
-- Keys: the public key lives in settings (every member reads it to subscribe); the private key
-- and the job's shared secret live only in Supabase (function secrets and Vault), set by the
-- one off GitHub workflow "Push setup". Nothing secret is in the repository or passes through a
-- chat (doc 14).

-- The public key. Empty until the setup workflow has run; empty means no phone can subscribe.
insert into public.settings (key, value, description) values
  ('push.vapid_public_key', '""', 'Web Push public key. Set by the Push setup workflow. Empty means push is off.')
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
    raise exception 'The push key is set by the Push setup workflow only' using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

create trigger settings_guard_push_key before update on public.settings
  for each row execute function private.guard_push_key();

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
    returning n.id, n.account_id, n.title, n.body, n.link_path
  )
  select c.id, s.id, s.endpoint, s.p256dh, s.auth_key, c.title, c.body, c.link_path
  from claimed c
  join private.reachable_accounts() r on r.account_id = c.account_id
  join public.push_subscriptions s on s.account_id = c.account_id;
end;
$$;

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

-- The minute job. It calls the function only when the setup has put its address and secret in
-- Vault, and only where pg_net exists (hosted Supabase and CI; not the local stand in).
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net with schema extensions;
  end if;
end;
$$;

create function private.ask_for_push() returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  url text;
  secret text;
begin
  if to_regclass('vault.decrypted_secrets') is null or to_regnamespace('net') is null then
    return;
  end if;
  execute $q$select decrypted_secret from vault.decrypted_secrets where name = 'push_function_url'$q$ into url;
  execute $q$select decrypted_secret from vault.decrypted_secrets where name = 'push_cron_secret'$q$ into secret;
  if url is null or secret is null then
    return;
  end if;
  if not exists (select 1 from public.notifications where pushed_at is null and created_at > now() - interval '1 hour') then
    return;
  end if;
  execute 'select net.http_post(url := $1, headers := $2, body := $3)'
    using url, jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', secret), '{}'::jsonb;
end;
$$;

select cron.schedule('push-send', '* * * * *', $$select private.ask_for_push()$$);

revoke all on function
  private.validate_push_key(),
  private.guard_push_key(),
  private.claim_push_batch(),
  private.push_report(uuid[], uuid[]),
  private.ask_for_push()
  from public, anon, authenticated;
