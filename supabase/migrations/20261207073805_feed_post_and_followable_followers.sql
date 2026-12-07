-- Two read-only functions the app was missing. Nothing existing changes.

-- ─── One post, by id ────────────────────────────────────────────────────────
-- A comment or reaction notification opens a post by its id. The app could only show a
-- post it had already loaded in a feed that session, so the tap landed on "Post not
-- available" for a post that existed. Same columns as the feed functions, and the same
-- gate: `feed_can_view` decides, so a post the caller may not see returns no row, exactly
-- like a post that does not exist.
create or replace function public.feed_post(p_post_id uuid)
returns table (
  id uuid, user_id uuid, display_name text, level integer, rank text, avatar_version integer,
  kind text, body text, audience text, workout_title text, workout_minutes integer, workout_sets integer,
  workout_records integer, photo_path text, created_at timestamptz,
  reactions jsonb, my_reaction text, comment_count integer, is_mine boolean, is_following boolean,
  author_followable boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.user_id, a.display_name, a.level, a.rank, a.avatar_version,
    p.kind, p.body, p.audience, p.workout_title, p.workout_minutes, p.workout_sets, p.workout_records,
    case when p.photo_ready then p.photo_path end, p.created_at,
    public.feed_reaction_tally((select auth.uid()), p.id),
    (select x.emoji from public.feed_reactions x where x.post_id = p.id and x.user_id = (select auth.uid())),
    (select count(*) from public.feed_comments m where m.post_id = p.id
       and (p.user_id = (select auth.uid()) or not public.athletes_blocked((select auth.uid()), m.user_id)))::integer,
    p.user_id = (select auth.uid()),
    exists (select 1 from public.athlete_follows f where f.follower_id = (select auth.uid()) and f.followee_id = p.user_id),
    a.discoverable and p.user_id <> (select auth.uid())
  from public.feed_posts p
  join public.athlete_profiles a on a.user_id = p.user_id
  where (select auth.uid()) is not null
    and p_post_id is not null
    and p.id = p_post_id
    and public.feed_can_view((select auth.uid()), p.id)
  limit 1;
$$;
revoke all on function public.feed_post(uuid) from anon, public;
grant execute on function public.feed_post(uuid) to authenticated;

-- ─── Which of my followers can be followed back ─────────────────────────────
-- `follow_athlete` refuses anyone who is not findable, and being findable is off by
-- default. The Followers list offered "Follow back" on every row, so for most followers
-- the button failed every time. This says which followers the button will work for.
-- It reveals nothing new: a findable athlete is, by their own choice, findable by anyone.
create or replace function public.followable_followers()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select f.follower_id
  from public.athlete_follows f
  join public.athlete_profiles p on p.user_id = f.follower_id
  where (select auth.uid()) is not null
    and f.followee_id = (select auth.uid())
    and p.discoverable
    and not public.athletes_blocked((select auth.uid()), f.follower_id)
  order by f.created_at desc
  limit 500;
$$;
revoke all on function public.followable_followers() from anon, public;
grant execute on function public.followable_followers() to authenticated;
