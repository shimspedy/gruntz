-- Optional Gruntz Studio services only. No existing backup, team, sign-in
-- or purchase rows are modified. All access goes through the Edge Function.
create table public.gruntz_studio_links (
  user_id uuid not null references auth.users(id) on delete cascade,
  device_hash text not null check (device_hash ~ '^[a-f0-9]{64}$'),
  billing_id uuid not null unique default gen_random_uuid(),
  primary key (user_id, device_hash)
);

create table public.gruntz_studio_trials (
  user_id uuid primary key references auth.users(id) on delete cascade,
  started_at timestamptz not null
);

create table public.gruntz_studio_cloud (
  user_id uuid primary key references auth.users(id) on delete cascade,
  rev bigint not null check (rev > 0),
  wid uuid not null,
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object' and
    snapshot ?& array['_rev', '_wid', 'routines', 'workouts'] and
    (snapshot->>'_rev')::bigint = rev and (snapshot->>'_wid')::uuid = wid and
    octet_length(snapshot::text) <= 20971520)
);

-- One counter per feature, reset in place, with a separate site cap on AI.
create table public.gruntz_studio_limits (
  user_id uuid references auth.users(id) on delete cascade,
  feature text not null check (feature in ('request', 'link', 'coach', 'nutrition', 'provider')),
  bucket timestamptz not null,
  calls integer not null check (calls > 0),
  check ((feature = 'provider') = (user_id is null)),
  unique nulls not distinct (user_id, feature)
);

alter table public.gruntz_studio_links enable row level security;
alter table public.gruntz_studio_trials enable row level security;
alter table public.gruntz_studio_cloud enable row level security;
alter table public.gruntz_studio_limits enable row level security;
revoke all on public.gruntz_studio_links, public.gruntz_studio_trials, public.gruntz_studio_cloud,
  public.gruntz_studio_limits from public, anon, authenticated, service_role;
-- Read only the existing backup trial marker, including in projects that
-- disabled automatic grants for service_role.
grant select (user_id, trial_started_at) on public.backups to service_role;
grant select, insert on public.gruntz_studio_links to service_role;
grant select, insert, update on public.gruntz_studio_trials, public.gruntz_studio_limits to service_role;
grant select, insert, update, delete on public.gruntz_studio_cloud to service_role;

-- Account creation (verified by Auth) is the latest permitted start. Local
-- and restored timestamps may only shorten the window, even across reinstalls.
create function public.gruntz_studio_trial(p_user uuid, p_start timestamptz)
returns boolean language sql security invoker set search_path = '' as $$
  insert into public.gruntz_studio_trials as t (user_id, started_at)
  values (p_user, least(now(), p_start,
    (select b.trial_started_at from public.backups b where b.user_id = p_user)))
  on conflict (user_id) do update set started_at = least(t.started_at, excluded.started_at)
  returning started_at + interval '360 hours' > now();
$$;

create function public.gruntz_studio_reserve(p_user uuid, p_feature text)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  bucket_start timestamptz := date_trunc('day', now(), 'UTC');
  max_calls int;
begin
  if p_user is null then return false; end if;
  case p_feature
    when 'request' then max_calls := 90; bucket_start := date_trunc('minute', now(), 'UTC');
    when 'link' then max_calls := 6;
    when 'coach' then max_calls := 25;
    when 'nutrition' then max_calls := 30;
    else return false;
  end case;
  insert into public.gruntz_studio_limits as q (user_id, feature, bucket, calls)
    values (p_user, p_feature, bucket_start, 1)
    on conflict (user_id, feature) do update
      set bucket = excluded.bucket, calls = case when q.bucket < excluded.bucket then 1 else q.calls + 1 end
      where q.bucket < excluded.bucket or (q.bucket = excluded.bucket and q.calls < max_calls);
  if not found then return false; end if;

  if p_feature in ('coach','nutrition') then
    insert into public.gruntz_studio_limits as q (user_id, feature, bucket, calls)
      values (null, 'provider', bucket_start, 1)
      on conflict (user_id, feature) do update
        set bucket = excluded.bucket, calls = case when q.bucket < excluded.bucket then 1 else q.calls + 1 end
        where q.bucket < excluded.bucket or (q.bucket = excluded.bucket and q.calls < 1500);
    if not found then return false; end if;
  end if;
  return true;
end;
$$;

revoke all on function public.gruntz_studio_trial(uuid,timestamptz),
  public.gruntz_studio_reserve(uuid,text) from public, anon, authenticated;
grant execute on function public.gruntz_studio_trial(uuid,timestamptz),
  public.gruntz_studio_reserve(uuid,text) to service_role;
