-- Bug hunt 15 Dec, bug 10: Profile "Recent games" > "All games" opened
-- Previous games (the log-your-score list), so a player could never see
-- more than the three games on their profile. This is the whole history,
-- one page at a time.
--
-- my_profile_history: the same rows as my_profile_recent
-- (20261202182054_match_a_speed.sql, same columns, joins and order), for
-- the caller only, newest first. The next page starts after the last row
-- shown: pass its kickoff_at and match_id (both null for the first page).
-- p_limit is 1 to 50, 20 by default.
--
-- New function only; my_profile_recent is not touched.

create or replace function public.my_profile_history(
  p_before_kickoff timestamptz default null,
  p_before_match uuid default null,
  p_limit integer default 20
)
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
    and (p_before_kickoff is null
         or r.kickoff_at < p_before_kickoff
         or (r.kickoff_at = p_before_kickoff and p_before_match is not null and r.match_id > p_before_match))
  order by r.kickoff_at desc, r.match_id
  limit greatest(1, least(coalesce(p_limit, 20), 50));
end;
$$;

revoke all on function public.my_profile_history(timestamptz, uuid, integer) from public, anon;
grant execute on function public.my_profile_history(timestamptz, uuid, integer) to authenticated, service_role;
