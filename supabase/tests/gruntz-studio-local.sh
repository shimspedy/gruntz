#!/bin/sh
# Disposable Postgres 15+ test. Never open a network listener or use project credentials.
set -eu
cd "$(dirname "$0")/../.."
d="$(mktemp -d /tmp/gruntz-studio.XXXXXXXX)"
trap 'pg_ctl -D "$d/db" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$d"' EXIT
initdb -D "$d/db" -U postgres -A trust -N -E UTF8 --locale=C >/dev/null
pg_ctl -D "$d/db" -o "-k $d -c listen_addresses='' -p 56183" -l "$d/postgres.log" start >/dev/null
sql() { psql -X -h "$d" -p 56183 -U postgres -d postgres --no-psqlrc -v ON_ERROR_STOP=1 "$@"; }
sql -q <<'SQL'
create role service_role bypassrls;
create role authenticated;
create role anon;
create schema auth;
create table auth.users (id uuid primary key);
create table public.backups (user_id uuid primary key, trial_started_at timestamptz);
insert into auth.users values ('11111111-aaaa-4aff-aa33-222222222222'), ('22222222-aaaa-4aff-aa33-222222222222');
insert into public.backups values ('22222222-aaaa-4aff-aa33-222222222222', now() - interval '16 days');
SQL
sql -q -f supabase/migrations/20261215180914_gruntz_studio_services.sql
sql -q <<'SQL'
do $$
declare r text; t text;
begin
  foreach r in array array['anon','authenticated'] loop
    foreach t in array array['gruntz_studio_links','gruntz_studio_trials','gruntz_studio_limits','gruntz_studio_cloud'] loop
      assert not has_table_privilege(r,t,'select,insert,update,delete,truncate');
      assert (select relrowsecurity from pg_class where oid = t::regclass);
    end loop;
    assert not has_function_privilege(r,'gruntz_studio_trial(uuid,timestamptz)','execute');
    assert not has_function_privilege(r,'gruntz_studio_reserve(uuid,text)','execute');
  end loop;
end;
$$;
set role service_role;
do $$
declare
  a uuid := '11111111-aaaa-4aff-aa33-222222222222';
  b uuid := '22222222-aaaa-4aff-aa33-222222222222';
  w uuid := gen_random_uuid();
begin
  assert gruntz_studio_trial(a,now() - interval '359 hours');
  assert not gruntz_studio_trial(a,now() - interval '360 hours');
  assert not gruntz_studio_trial(a,now());
  assert not gruntz_studio_trial(b,now());
  assert not gruntz_studio_reserve(a,'unknown');
  for n in 1..30 loop assert gruntz_studio_reserve(b,'nutrition'); end loop;
  assert not gruntz_studio_reserve(b,'nutrition');
  assert gruntz_studio_reserve(b,'coach');
  insert into gruntz_studio_links (user_id,device_hash) values (a,repeat('a',64)),(b,repeat('a',64));
  assert (select count(distinct billing_id) = 2 from gruntz_studio_links);
  insert into gruntz_studio_cloud (user_id,rev,wid,snapshot) values
    (a,1,w,jsonb_build_object('_rev',1,'_wid',w,'workouts','[]'::jsonb,'routines','[]'::jsonb));
  update gruntz_studio_cloud set snapshot=snapshot where user_id=b and rev=1 and wid=w;
  assert not found;
end;
$$;
SQL
# Six concurrent claimants competing for the final daily slot.
sql -q -c "set role service_role; select gruntz_studio_reserve('11111111-aaaa-4aff-aa33-222222222222','coach') from generate_series(1,24)" >/dev/null
for n in 1 2 3 4 5 6; do
  sql -qAtc "set role service_role; select gruntz_studio_reserve('11111111-aaaa-4aff-aa33-222222222222','coach')" > "$d/claim$n" &
done
wait
test "$(cat "$d"/claim* | grep -c '^t$')" -eq 1
test "$(cat "$d"/claim* | grep -c '^f$')" -eq 5
sql -q <<'SQL'
do $$
begin
  assert (select calls = 56 from gruntz_studio_limits where feature='provider');
  delete from auth.users;
  assert not exists (select 1 from gruntz_studio_trials);
  assert not exists (select 1 from gruntz_studio_links);
  assert not exists (select 1 from gruntz_studio_limits where user_id is not null);
  assert not exists (select 1 from gruntz_studio_cloud);
end;
$$;
SQL
echo "Gruntz Studio SQL checks passed"
