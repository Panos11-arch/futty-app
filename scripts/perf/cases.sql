-- Step A (speed): the server calls the slow screens make, as the app makes
-- them, timed with EXPLAIN ANALYZE as perf.viewer() (signed in, RLS on).
-- Loaded by measure.ts after seed.sql, in the same rolled-back transaction.
--
-- Tokens replaced before each run:
--   :viewer      the viewer (team 1's captain)
--   :match_log   his match that ended an hour ago (After the game: log the score)
--   :match_done  a confirmed match of his (After the game: man of the match; Match page)
--   :team1       his team
--   :booking     one of his half-pitch bookings

create table perf.cases (sort serial, screen text not null, name text not null, sql text not null);

insert into perf.cases (screen, name, sql) values
-- After the game (app/match/after-game.tsx)
('After the game', 'get_match_log (to log)', 'select public.get_match_log(:match_log)'),
('After the game', 'get_match_log (confirmed)', 'select public.get_match_log(:match_done)'),
('After the game', 'get_match_page', 'select public.get_match_page(:match_done)'),
('After the game', 'roster: match_players', 'select id, side, profile_id, guest_name, left_at from public.match_players where match_id = :match_done order by created_at'),
('After the game', 'roster: match_attendance', 'select profile_id from public.match_attendance where match_id = :match_done'),
('After the game', 'roster: get_public_profiles', 'select * from public.get_public_profiles(array(select mp.profile_id from public.match_players mp where mp.match_id = :match_done and mp.profile_id is not null))'),
('After the game', 'roster: get_match_roster (new: the three above in one call)', 'select public.get_match_roster(:match_done)'),
-- Browse teams (app/browse-teams.tsx)
('Browse teams', 'browse_looking_teams (no filters)', 'select * from public.browse_looking_teams()'),
('Browse teams', 'browse_looking_teams (5-a-side, Limassol)', 'select * from public.browse_looking_teams(''5-a-side'', ''Limassol'')'),
('Browse teams', 'city_centres', 'select city from public.city_centres order by city'),
('Browse teams', 'my_publishable_bookings', 'select * from public.my_publishable_bookings()'),
('Browse teams', 'my_play_as_teams', 'select * from public.my_play_as_teams(:booking)'),
-- Match page (app/match/[id].tsx)
('Match page', 'result match (matches + embeds)',
 'select m.*, (select json_agg(s) from public.match_sides s where s.match_id = m.id),
         (select json_agg(r) from public.match_result_submissions r where r.match_id = m.id),
         (select json_agg(p) from public.match_players p where p.match_id = m.id and p.profile_id = :viewer),
         (select v.name from public.venues v where v.id = m.venue_id)
  from public.matches m where m.id = :match_done'),
('Match page', 'my teams (team_members + teams)', 'select tm.role, t.* from public.team_members tm join public.teams t on t.id = tm.team_id where tm.profile_id = :viewer order by tm.joined_at'),
('Match page', 'formation presets', 'select formation from public.match_formation_presets where players_per_side = 5'),
-- Rankings → Power ranking
('Power ranking', 'my_most_played_format', 'select * from public.my_most_played_format()'),
('Power ranking', 'get_power_ranking (5-a-side)', 'select * from public.get_power_ranking(''5-a-side'')'),
('Power ranking', 'get_team_power_ranking', 'select * from public.get_team_power_ranking(:team1)'),
-- Home
('Home', 'get_my_matches_to_log', 'select public.get_my_matches_to_log()'),
('Home', 'get_my_motm_votes', 'select public.get_my_motm_votes()'),
('Home', 'get_my_scores_to_check', 'select public.get_my_scores_to_check()'),
('Home', 'my_owed', 'select * from public.my_owed()'),
('Home', 'my_open_opponent_offers', 'select * from public.my_open_opponent_offers()'),
('Home', 'my_no_opponent_choices', 'select * from public.my_no_opponent_choices()'),
('Home', 'find_matches', 'select * from public.find_matches()'),
('Home', 'get_my_streak', 'select * from public.get_my_streak()'),
-- Community
('Community', 'community_feed (for_you)', 'select * from public.community_feed(''for_you'')'),
('Community', 'community_feed (following)', 'select * from public.community_feed(''following'')'),
('Community', 'community_feed (city)', 'select * from public.community_feed(''city'')'),
('Community', 'list_players', 'select * from public.list_players()'),
('Community', 'follow_suggestions', 'select * from public.follow_suggestions(20)'),
('Community', 'search_players', 'select * from public.search_players(''perf'', 20)'),
('Community', 'my_friends', 'select * from public.my_friends()'),
('Community', 'my_friend_request_count', 'select * from public.my_friend_request_count()'),
('Community', 'my_unread_message_count', 'select * from public.my_unread_message_count()'),
-- Profile
('Profile', 'my_profile_summary', 'select * from public.my_profile_summary()'),
('Profile', 'my_profile_season', 'select * from public.my_profile_season(null)'),
('Profile', 'my_profile_recent', 'select * from public.my_profile_recent(3)'),
('Profile', 'my_profile_showed_up', 'select * from public.my_profile_showed_up(null)'),
('Profile', 'my_teammates', 'select * from public.my_teammates(20)'),
('Profile', 'my_venues', 'select * from public.my_venues(20)'),
('Profile', 'my_player_card', 'select * from public.my_player_card()');

-- Median EXPLAIN ANALYZE execution time (ms) of p_sql as the viewer, over
-- p_runs runs after one warm-up. Null when the call raised (the error is
-- returned instead).
create function perf.time_case(p_sql text, p_runs integer default 7, out ms numeric, out rows bigint, out error text)
language plpgsql
as $$
declare
  v_sql text := p_sql;
  v_plan json;
  v_times numeric[] := '{}';
  i integer;
begin
  v_sql := replace(v_sql, ':match_log', quote_literal(perf.match_n(161)) || '::uuid');
  v_sql := replace(v_sql, ':match_done', quote_literal(perf.match_n(148)) || '::uuid');
  v_sql := replace(v_sql, ':viewer', quote_literal(perf.viewer()) || '::uuid');
  v_sql := replace(v_sql, ':team1', quote_literal(perf.team_n(1)) || '::uuid');
  v_sql := replace(v_sql, ':booking', quote_literal(perf.viewer_booking()) || '::uuid');
  perform tests.act_as(perf.viewer());
  begin
    for i in 0 .. p_runs loop
      execute 'explain (analyze, format json) ' || v_sql into v_plan;
      if i > 0 then
        v_times := v_times || (v_plan -> 0 ->> 'Execution Time')::numeric;
      end if;
    end loop;
    rows := (v_plan -> 0 -> 'Plan' ->> 'Actual Rows')::bigint;
  exception when others then
    error := sqlerrm;
  end;
  perform tests.act_as_postgres();
  if error is null then
    select round(percentile_cont(0.5) within group (order by t)::numeric, 2) into ms from unnest(v_times) t;
  end if;
end;
$$;
