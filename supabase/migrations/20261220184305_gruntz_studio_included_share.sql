-- Accounts in their included days may use at most 500 of the site's 1500 daily
-- AI calls. Before this, a few dozen new accounts could spend the whole
-- allowance and every subscriber was refused until midnight UTC. The total
-- stays 1500. No account, backup, team or purchase row is modified.
alter table public.gruntz_studio_limits
  drop constraint gruntz_studio_limits_feature_check,
  drop constraint gruntz_studio_limits_check,
  add constraint gruntz_studio_limits_feature_check
    check (feature in ('request', 'link', 'coach', 'nutrition', 'provider', 'provider_included')),
  add constraint gruntz_studio_limits_check
    check ((feature in ('provider', 'provider_included')) = (user_id is null));

drop function public.gruntz_studio_reserve(uuid, text);
create function public.gruntz_studio_reserve(p_user uuid, p_feature text, p_included boolean default false)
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
    perform pg_advisory_xact_lock(hashtext('gruntz_studio_limits'), hashtext('provider'));
    if exists (select 1 from public.gruntz_studio_limits q where q.user_id is null and q.bucket = bucket_start
        and ((q.feature = 'provider' and q.calls >= 1500)
          or (included and q.feature = 'provider_included' and q.calls >= 500))) then
      return false;
    end if;
  end if;

  insert into public.gruntz_studio_limits as q (user_id, feature, bucket, calls)
    values (p_user, p_feature, bucket_start, 1)
    on conflict (user_id, feature) do update
      set bucket = excluded.bucket, calls = case when q.bucket < excluded.bucket then 1 else q.calls + 1 end
      where q.bucket < excluded.bucket or (q.bucket = excluded.bucket and q.calls < max_calls);
  if not found then return false; end if;

  if ai then
    insert into public.gruntz_studio_limits as q (user_id, feature, bucket, calls)
      select null::uuid, f, bucket_start, 1
        from unnest(case when included then array['provider', 'provider_included'] else array['provider'] end) f
      on conflict (user_id, feature) do update
        set bucket = excluded.bucket, calls = case when q.bucket < excluded.bucket then 1 else q.calls + 1 end;
  end if;
  return true;
end;
$$;

revoke all on function public.gruntz_studio_reserve(uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.gruntz_studio_reserve(uuid, text, boolean) to service_role;
