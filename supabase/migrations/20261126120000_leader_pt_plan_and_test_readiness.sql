-- Leader tools, third pass: a team PT plan the leader sets, and opt-in test readiness.
--
-- Additive only: new nullable columns and two functions. No current build reads or
-- writes these columns, so older apps are unaffected.
--
-- Privacy:
--  * Test readiness is off unless the athlete turns it on in the app. It is three things:
--    the test's short name, estimated chart points, and a pass / not-yet / unknown flag.
--    No event scores, body measurements, age or sex are ever sent.
--  * The PT plan is a plan id from the app's bundled library plus a short note. It names
--    no place and no time.
--  * Both are written only through the functions below; the tables stay read-only.

-- ─── 1. Test readiness on the roster ───────────────────────────────────────────
alter table public.team_members add column if not exists test_label text;
alter table public.team_members add column if not exists test_points numeric(5, 1);
alter table public.team_members add column if not exists test_passing boolean;
alter table public.team_members add column if not exists test_updated_at timestamptz;

alter table public.team_members drop constraint if exists team_members_test_label_shape;
alter table public.team_members add constraint team_members_test_label_shape
  check (test_label is null or char_length(test_label) between 1 and 24);
alter table public.team_members drop constraint if exists team_members_test_points_range;
alter table public.team_members add constraint team_members_test_points_range
  check (test_points is null or (test_points >= 0 and test_points <= 600));

-- Sets the caller's readiness in every team they are in. A null label clears it, which
-- is what turning sharing off sends.
create or replace function public.update_team_test(p_label text, p_points numeric, p_passing boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  label text := nullif(btrim(coalesce(p_label, '')), '');
begin
  if caller is null then raise exception 'NOT_SIGNED_IN'; end if;
  if label is not null and char_length(label) > 24 then raise exception 'INVALID_TEST'; end if;
  if label is not null and (p_points is null or p_points < 0 or p_points > 600) then raise exception 'INVALID_TEST'; end if;
  update public.team_members m
  set test_label = label,
      test_points = case when label is null then null else round(p_points, 1) end,
      test_passing = case when label is null then null else p_passing end,
      test_updated_at = case when label is null then null else now() end
  where m.user_id = caller
    -- Rows that already say this are left alone, so a repeat sync writes nothing.
    and (m.test_label is distinct from label
      or m.test_points is distinct from (case when label is null then null else round(p_points, 1) end)
      or m.test_passing is distinct from (case when label is null then null else p_passing end));
end;
$$;
revoke all on function public.update_team_test(text, numeric, boolean) from anon, public;
grant execute on function public.update_team_test(text, numeric, boolean) to authenticated;

-- ─── 2. Team PT plan ───────────────────────────────────────────────────────────
alter table public.teams add column if not exists pt_plan_id text;
alter table public.teams add column if not exists pt_note text;
alter table public.teams add column if not exists pt_set_at timestamptz;

alter table public.teams drop constraint if exists teams_pt_plan_shape;
alter table public.teams add constraint teams_pt_plan_shape
  check (pt_plan_id is null or pt_plan_id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,119}$');
alter table public.teams drop constraint if exists teams_pt_note_length;
alter table public.teams add constraint teams_pt_note_length
  check (pt_note is null or char_length(pt_note) <= 200);

-- Only a leader of that team may set or clear its plan. A null plan id clears it.
create or replace function public.set_team_pt_plan(p_team_id uuid, p_plan_id text, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  plan text := nullif(btrim(coalesce(p_plan_id, '')), '');
  note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if caller is null then raise exception 'NOT_SIGNED_IN'; end if;
  if not exists (
    select 1 from public.team_members
    where team_id = p_team_id and user_id = caller and role = 'leader'
  ) then
    raise exception 'NOT_LEADER';
  end if;
  if plan is not null and plan !~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,119}$' then raise exception 'INVALID_PLAN'; end if;
  if note is not null and char_length(note) > 200 then raise exception 'INVALID_PLAN'; end if;
  update public.teams
  set pt_plan_id = plan,
      pt_note = case when plan is null then null else note end,
      pt_set_at = case when plan is null then null else now() end
  where id = p_team_id;
end;
$$;
revoke all on function public.set_team_pt_plan(uuid, text, text) from anon, public;
grant execute on function public.set_team_pt_plan(uuid, text, text) to authenticated;
