-- N4c-3 (Decision 6, Panos, 8 December): the server returns a code and the app
-- shows the words. The two standings reads gain 'rulesCode' beside 'rules':
-- the app shows its own words for the code (en.json/el.json), and 'rules'
-- stays word for word for app builds already on phones.
--
-- Each sentence is one constant (no points, counts or other values), so the
-- code alone covers it. Re-created from their only definitions
-- (20261126230200_match_s10_competition.sql and
-- 20261127130400_match_s10a_tournament_reads.sql), word for word apart from
-- the lines marked "N4c-3: added". The signatures don't change; the grants
-- are re-stated as in the originals.

create or replace function public.get_competition_standings(p_season_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_season uuid;
begin
  perform public.competition_require_player();
  v_season := public.competition_season(p_season_id);
  return jsonb_build_object(
    'rules', 'Teams level on points: goal difference, then goals scored, then head-to-head points, then team name.',
    'rulesCode', 'league_tiebreaks', -- N4c-3: added
    'tables', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', l.id,
               'name', l.name,
               'rows', coalesce((select jsonb_agg(jsonb_build_object(
                          'pos', s.pos, 'teamId', s.team_id, 'teamName', s.team_name,
                          'played', s.played, 'won', s.won, 'drawn', s.drawn, 'lost', s.lost,
                          'goalsFor', s.goals_for, 'goalsAgainst', s.goals_against, 'goalDiff', s.goal_diff,
                          'points', s.points, 'form', to_jsonb(s.form), 'zone', s.zone) order by s.pos)
                        from public.league_standings(l.id) s), '[]'::jsonb))
             order by l.name)
      from public.leagues l
      where l.id in (select public.league_season_tables(v_season))), '[]'::jsonb));
end;
$$;

create or replace function public.get_tournament_standings(p_tournament_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.competition_require_player();
  if not exists (select 1 from public.tournaments where id = p_tournament_id) then
    raise exception 'tournament_not_found';
  end if;
  return jsonb_build_object(
    'rules', 'Teams level on points: goal difference, then goals scored, then head-to-head, then the organiser''s draw.',
    'rulesCode', 'tournament_tiebreaks', -- N4c-3: added
    'groups', (
      select jsonb_agg(jsonb_build_object(
               'group', g.letter,
               'needsDraw', coalesce((select bool_or(s.needs_draw)
                                      from public.tournament_group_standings(p_tournament_id, g.letter) s), false),
               'rows', coalesce((select jsonb_agg(jsonb_build_object(
                                          'pos', s.pos, 'teamId', s.team_id, 'teamName', s.team_name,
                                          'kitColour', s.kit_colour, 'played', s.played, 'won', s.won,
                                          'drawn', s.drawn, 'lost', s.lost, 'goalsFor', s.goals_for,
                                          'goalsAgainst', s.goals_against, 'goalDiff', s.goal_diff,
                                          'points', s.points, 'qualifies', s.pos <= 2) order by s.pos)
                                 from public.tournament_group_standings(p_tournament_id, g.letter) s), '[]'::jsonb))
             order by g.letter)
      from unnest(array['A', 'B', 'C', 'D']) g(letter)));
end;
$$;

revoke all on function public.get_competition_standings(uuid) from public, anon;
revoke all on function public.get_tournament_standings(uuid) from public, anon;
grant execute on function public.get_competition_standings(uuid) to authenticated, service_role;
grant execute on function public.get_tournament_standings(uuid) to authenticated, service_role;
