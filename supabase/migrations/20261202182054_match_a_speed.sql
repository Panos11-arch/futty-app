-- Step A (speed): the same answers, sooner. Nothing here changes a rule,
-- an amount, a row a caller sees or who may call what. Measured on the
-- local database with scripts/perf/seed.sql (scripts/perf/measure.ts; the
-- before/after table is in the PR).
--
-- 1. Indexes, each for reads that scanned a whole table:
--      team_members (profile_id)   "my teams" (useMyTeams' team_members?profile_id=eq.),
--                                  can_view_match and match_side_writer's captain
--                                  checks, browse_looking_teams' "not my team",
--                                  my_owed, community_feed. Only (team_id,
--                                  profile_id) was indexed.
--      match_sides (team_id)       match_form_sides / match_form_players by team
--                                  (team_level, my_venues, my_profile_season),
--                                  can_view_match's team-captain branch.
--      booking_sides (captain_id)  my_publishable_bookings (Browse teams), the
--                                  side-A captain's bookings.
--
-- 2. Planning, not running, was the time in three Profile and Rankings
--    reads: the match_stat_players view stack takes 15 to 60 ms to plan and
--    about 1 ms to run. A `language sql` function plans its query on every
--    call (Postgres 17), and a plpgsql query with parameters is planned
--    afresh for its first calls on each connection. So, same queries:
--      my_most_played_format   sql -> plpgsql, the query unchanged (no
--                              parameters, so its plan is kept per connection).
--                              Gates the Rankings tab's list.
--                              From 20261126240000_match_s15_rankings.sql.
--      my_profile_recent       sql -> plpgsql with plan_cache_mode =
--                              force_generic_plan, the query unchanged.
--                              From 20261126125309_match_profile_summary.sql.
--      my_venues               plan_cache_mode = force_generic_plan only; the
--                              definition (20261126180000_match_profile_more.sql)
--                              is not touched.
--    Same signatures and return types, so create or replace keeps every
--    grant; they stay security definer with search_path = ''.
--
-- 3. get_match_roster: what useMatchRoster read in three calls one after
--    another (match_players, match_attendance, then get_public_profiles for
--    their profile ids), in one. Each part is read exactly as before:
--    match_players and match_attendance only when can_view_match (their RLS
--    policy), and the names through get_public_profiles itself, as the
--    caller, so blocks, hidden minors and deleted accounts are applied by
--    the same code. The old reads stay.

-- ---- 1. Indexes -------------------------------------------------------------------------------

create index if not exists team_members_profile_idx on public.team_members (profile_id);
create index if not exists match_sides_team_idx on public.match_sides (team_id) where team_id is not null;
create index if not exists booking_sides_captain_idx on public.booking_sides (captain_id);

-- ---- 2. Plans ---------------------------------------------------------------------------------

create or replace function public.my_most_played_format()
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return (
    select m.format
    from public.match_stat_players s
    join public.matches m on m.id = s.match_id
    where s.profile_id = auth.uid()
      and m.format in ('5-a-side', '6-a-side', '7-a-side', '9-a-side', '11-a-side')
    group by m.format
    order by count(*) desc,
             array_position(array['5-a-side', '6-a-side', '7-a-side', '9-a-side', '11-a-side'], m.format)
    limit 1
  );
end;
$$;

create or replace function public.my_profile_recent(p_limit integer default 3)
returns table (
  match_id uuid,
  kickoff_at timestamptz,
  venue_id uuid,
  venue_name text,
  format text,
  label text,
  opponent_label text,
  team_id uuid,
  opponent_team_id uuid,
  goals_for integer,
  goals_against integer,
  result text,
  goals integer,
  assists integer,
  rating numeric
)
language plpgsql
stable
security definer
set search_path = ''
set plan_cache_mode = force_generic_plan
as $$
begin
  return query
  select r.match_id, r.kickoff_at, r.venue_id, r.venue_name, m.format, r.label, r.opponent_label,
         r.team_id, r.opponent_team_id, s.team_goals_for, s.team_goals_against, r.result,
         s.goals, s.assists, s.rating
  from public.player_recent_matches r
  join public.match_stat_players s on s.match_id = r.match_id and s.profile_id = r.profile_id
  join public.matches m on m.id = r.match_id
  where auth.uid() is not null and r.profile_id = auth.uid()
  order by r.kickoff_at desc, r.match_id
  limit greatest(1, least(coalesce(p_limit, 3), 20));
end;
$$;

alter function public.my_venues(integer) set plan_cache_mode = force_generic_plan;

-- ---- 3. get_match_roster ----------------------------------------------------------------------

-- { players: match_players rows (id, side, profile_id, guest_name, left_at)
--            in created_at order, as the app selected them,
--   checkedIn: the profile ids in match_attendance (by id; the app makes a set of them),
--   profiles: get_public_profiles(the players' profile ids) as the caller
--             would get them, or [] when there are none (the app made no
--             call then) }.
-- Someone who can't see the match gets empty lists, as RLS gave him.
create function public.get_match_roster(p_match_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_players jsonb := '[]';
  v_checked_in jsonb := '[]';
  v_ids uuid[];
  v_profiles jsonb := '[]';
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  if public.can_view_match(p_match_id) then
    select coalesce(jsonb_agg(jsonb_build_object('id', mp.id, 'side', mp.side, 'profile_id', mp.profile_id,
                                                 'guest_name', mp.guest_name, 'left_at', mp.left_at)
                              order by mp.created_at, mp.id), '[]'),
           array_agg(mp.profile_id order by mp.created_at, mp.id) filter (where mp.profile_id is not null)
    into v_players, v_ids
    from public.match_players mp
    where mp.match_id = p_match_id;

    select coalesce(jsonb_agg(a.profile_id order by a.profile_id), '[]') into v_checked_in
    from public.match_attendance a
    where a.match_id = p_match_id;
  end if;
  if cardinality(v_ids) > 0 then
    select coalesce(jsonb_agg(to_jsonb(p)), '[]') into v_profiles
    from public.get_public_profiles(v_ids) p;
  end if;
  return jsonb_build_object('players', v_players, 'checkedIn', v_checked_in, 'profiles', v_profiles);
end;
$$;

revoke all on function public.get_match_roster(uuid) from public, anon;
grant execute on function public.get_match_roster(uuid) to authenticated, service_role;
