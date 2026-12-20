-- The member services are named Gruntz Pro, not Studio. Tables, their
-- constraints and the two functions are renamed in place: no row is copied,
-- changed or removed. The old names stay as thin stand-ins so the function
-- version that is live while this runs, and any rollback to it, keeps working.
alter table public.gruntz_studio_links rename to gruntz_pro_links;
alter table public.gruntz_studio_trials rename to gruntz_pro_trials;
alter table public.gruntz_studio_cloud rename to gruntz_pro_cloud;
alter table public.gruntz_studio_limits rename to gruntz_pro_limits;

do $$
declare r record;
begin
  for r in select conrelid::regclass as tbl, conname from pg_constraint
      where connamespace = 'public'::regnamespace and conname like 'gruntz\_studio\_%' loop
    execute format('alter table %s rename constraint %I to %I', r.tbl, r.conname,
      replace(r.conname, 'gruntz_studio_', 'gruntz_pro_'));
  end loop;
  for r in select indexname from pg_indexes
      where schemaname = 'public' and indexname like 'gruntz\_studio\_%' loop
    execute format('alter index public.%I rename to %I', r.indexname,
      replace(r.indexname, 'gruntz_studio_', 'gruntz_pro_'));
  end loop;
end;
$$;

drop function public.gruntz_studio_trial(uuid, timestamptz);
drop function public.gruntz_studio_reserve(uuid, text, boolean);

-- Account creation (verified by Auth) is the latest permitted start. Local
-- and restored timestamps may only shorten the window, even across reinstalls.
create function public.gruntz_pro_trial(p_user uuid, p_start timestamptz)
returns boolean language sql security invoker set search_path = '' as $$
  insert into public.gruntz_pro_trials as t (user_id, started_at)
  values (p_user, least(now(), p_start,
    (select b.trial_started_at from public.backups b where b.user_id = p_user)))
  on conflict (user_id) do update set started_at = least(t.started_at, excluded.started_at)
  returning started_at + interval '360 hours' > now();
$$;

create function public.gruntz_pro_reserve(p_user uuid, p_feature text, p_included boolean default false)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  bucket_start timestamptz := date_trunc('day', now(), 'UTC');
  max_calls int;
  ai boolean := p_feature in ('coach', 'nutrition');
  included boolean := coalesce(p_included, false);
begin
  if p_user is null then return false; end if;
  case p_feature
    when 'request' then max_calls := 90; bucket_start := date_trunc('minute', now(), 'UTC');
    when 'link' then max_calls := 6;
    when 'coach' then max_calls := 25;
    when 'nutrition' then max_calls := 30;
    else return false;
  end case;

  if ai then
    -- One writer at a time for the site counters, so the checks below hold.
    perform pg_advisory_xact_lock(hashtext('gruntz_pro_limits'), hashtext('provider'));
    if exists (select 1 from public.gruntz_pro_limits q where q.user_id is null and q.bucket = bucket_start
        and ((q.feature = 'provider' and q.calls >= 1500)
          or (included and q.feature = 'provider_included' and q.calls >= 500))) then
      return false;
    end if;
  end if;

  insert into public.gruntz_pro_limits as q (user_id, feature, bucket, calls)
    values (p_user, p_feature, bucket_start, 1)
    on conflict (user_id, feature) do update
      set bucket = excluded.bucket, calls = case when q.bucket < excluded.bucket then 1 else q.calls + 1 end
      where q.bucket < excluded.bucket or (q.bucket = excluded.bucket and q.calls < max_calls);
  if not found then return false; end if;

  if ai then
    insert into public.gruntz_pro_limits as q (user_id, feature, bucket, calls)
      select null::uuid, f, bucket_start, 1
        from unnest(case when included then array['provider', 'provider_included'] else array['provider'] end) f
      on conflict (user_id, feature) do update
        set bucket = excluded.bucket, calls = case when q.bucket < excluded.bucket then 1 else q.calls + 1 end;
  end if;
  return true;
end;
$$;

-- Stand-ins under the old names. They hold no data and add no access.
create function public.gruntz_studio_trial(p_user uuid, p_start timestamptz)
returns boolean language sql security invoker set search_path = '' as $$
  select public.gruntz_pro_trial(p_user, p_start);
$$;
create function public.gruntz_studio_reserve(p_user uuid, p_feature text, p_included boolean default false)
returns boolean language sql security invoker set search_path = '' as $$
  select public.gruntz_pro_reserve(p_user, p_feature, p_included);
$$;
create view public.gruntz_studio_links with (security_invoker = true) as
  select user_id, device_hash, billing_id from public.gruntz_pro_links;
create view public.gruntz_studio_cloud with (security_invoker = true) as
  select user_id, rev, wid, snapshot from public.gruntz_pro_cloud;

revoke all on function public.gruntz_pro_trial(uuid, timestamptz), public.gruntz_pro_reserve(uuid, text, boolean),
  public.gruntz_studio_trial(uuid, timestamptz), public.gruntz_studio_reserve(uuid, text, boolean)
  from public, anon, authenticated;
grant execute on function public.gruntz_pro_trial(uuid, timestamptz), public.gruntz_pro_reserve(uuid, text, boolean),
  public.gruntz_studio_trial(uuid, timestamptz), public.gruntz_studio_reserve(uuid, text, boolean)
  to service_role;
revoke all on public.gruntz_studio_links, public.gruntz_studio_cloud from public, anon, authenticated, service_role;
grant select, insert on public.gruntz_studio_links to service_role;
grant select, insert, update, delete on public.gruntz_studio_cloud to service_role;

notify pgrst, 'reload schema';
