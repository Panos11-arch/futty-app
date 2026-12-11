-- Share cards (Panos, 11 December): each side's team kit colour on the match
-- page, so the result card can draw both team avatars (components/match/
-- team-badge.tsx) with a ring in the kit colour. kitColour is the team's kit
-- token (teams.kit_colour, S20A), null for a side with no team (a pickup)
-- and for a team made before S20A. Everything else is as
-- 20261125140100_match_s13b_logging.sql.

create or replace function public.get_match_page(p_match_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_match public.matches;
  v_played boolean;
  v_closes timestamptz;
begin
  select * into v_match from public.matches where id = p_match_id;
  if not found or v_uid is null or not public.match_page_visible(p_match_id) then
    raise exception 'match_not_found';
  end if;
  -- Confirmed by a result (not a forfeit): it has a score, goals and a vote.
  v_played := v_match.status = 'confirmed' and v_match.forfeit_side is null;
  v_closes := case when v_played then v_match.confirmed_at + interval '24 hours' end;

  return jsonb_build_object(
    'matchId', v_match.id,
    'status', v_match.status,
    'kind', v_match.kind,
    'format', v_match.format,
    'playersPerSide', v_match.players_per_side,
    'kickoffAt', v_match.kickoff_at,
    'kickoffLocal', to_char(v_match.kickoff_at at time zone 'Asia/Nicosia', 'YYYY-MM-DD"T"HH24:MI:SS'),
    'endsAt', v_match.ends_at,
    'venue', (select jsonb_build_object('id', v.id, 'name', v.name) from public.venues v where v.id = v_match.venue_id),
    'sides', (select coalesce(jsonb_agg(jsonb_build_object(
                'side', s.side,
                'label', s.label,
                'teamId', s.team_id,
                'kitColour', (select t.kit_colour from public.teams t where t.id = s.team_id),
                'score', case when v_played then case s.side when 'a' then v_match.side_a_score else v_match.side_b_score end end)
              order by s.side), '[]')
              from public.match_sides s where s.match_id = p_match_id),
    'forfeit', case when v_match.status = 'confirmed' and v_match.forfeit_side is not null
                    then jsonb_build_object('side', v_match.forfeit_side, 'reason', v_match.forfeit_reason) end,
    'confirmedAt', case when v_match.status = 'confirmed' then v_match.confirmed_at end,
    'scorersOpenUntil', v_closes,
    'motmVotingClosesAt', v_closes,
    'motmOpen', coalesce(now() < v_closes, false),
    'goals', case when v_played then (
               select coalesce(jsonb_agg(jsonb_build_object(
                        'side', g.side,
                        'scorer', public.match_player_json(g.scorer_player_id),
                        'assist', public.match_player_json(g.assist_player_id))
                      order by g.side, g.sort), '[]')
               from public.match_goals g where g.match_id = p_match_id)
             else '[]' end,
    -- S13B: assists as tallies, and every player's match rating.
    'assists', case when v_played then (
                 select coalesce(jsonb_agg(public.match_player_json(a.player_id)
                                           || jsonb_build_object('side', a.side, 'assists', a.assists)
                                           order by a.side, a.assists desc, a.player_id), '[]')
                 from public.match_assists a where a.match_id = p_match_id)
               else '[]' end,
    'ratings', case when v_played then (
                 select coalesce(jsonb_agg(public.match_player_json(r.player_id)
                                           || jsonb_build_object('side', mp.side, 'rating', r.rating)
                                           order by r.rating desc, r.player_id), '[]')
                 from public.match_player_ratings r
                 join public.match_players mp on mp.id = r.player_id
                 where r.match_id = p_match_id)
               else '[]' end,
    'motm', case when v_played and now() >= v_closes then (
              with tally as (
                select v.nominee_player_id, count(*) as votes
                from public.motm_votes v where v.match_id = p_match_id
                group by v.nominee_player_id
              )
              select coalesce(jsonb_agg(public.match_player_json(t.nominee_player_id) || jsonb_build_object('votes', t.votes)
                                        order by t.nominee_player_id), '[]')
              from tally t
              where t.votes = (select max(votes) from tally))
            else '[]' end,
    'myVote', (select v.nominee_player_id from public.motm_votes v
               where v.match_id = p_match_id and v.voter_profile_id = v_uid),
    -- Levels like Playtomic: the "Check the score" card, if the match has one.
    'scoreCheck', case when v_match.score_check is not null then jsonb_build_object(
                    'state', public.match_score_check_state(v_match),
                    'canAnswer', public.match_score_check_state(v_match) = 'pending'
                                 and exists (select 1 from public.match_score_checkers(p_match_id) c where c = v_uid),
                    'checkUntil', v_match.score_check_since + interval '24 hours') end,
    -- A position whose player has since left or changed side is left out.
    'lineups', (select coalesce(jsonb_agg(jsonb_build_object(
                  'side', l.side,
                  'formation', l.formation,
                  'positions', (
                    select coalesce(jsonb_agg(public.match_player_json(mp.id) || jsonb_build_object('key', e.key)
                                              order by array_position(public.match_formation_positions(l.formation), e.key)), '[]')
                    from jsonb_each_text(l.positions) e
                    join public.match_players mp on mp.id = e.value::uuid
                    where mp.match_id = l.match_id and mp.side = l.side and mp.left_at is null))
                order by l.side), '[]')
                from public.match_lineups l where l.match_id = p_match_id)
  );
end;
$$;

revoke all on function public.get_match_page(uuid) from public, anon;
grant execute on function public.get_match_page(uuid) to authenticated, service_role;
