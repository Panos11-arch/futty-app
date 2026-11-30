-- Results and man of the match after a game (decided by Panos, 30 November).
--
-- Logging opens at the END of the match, not at kickoff: from ends_at until
-- result_deadline_at. Re-created from their latest definitions, with only
-- the window changed (and the new fields noted below):
--   log_match_result       20261127130200_match_s10a_tournament_play.sql.
--                          Before ends_at it refuses with too_early (it was
--                          result_window_closed before kickoff). A match that
--                          is no longer open, or past its deadline, is still
--                          result_window_closed.
--   get_match_log          20261125140100_match_s13b_logging.sql. canLog from
--                          ends_at; new logOpensAt and logOpensLocal (Cyprus
--                          "HH:MM") while a captain must still wait for the
--                          end, so the match page can say "Log the score from
--                          17:00"; null otherwise.
--   get_my_matches_to_log  20261125140100_match_s13b_logging.sql. Home's "Log
--                          the score" from ends_at.
-- The match_after_game push already opens from ends_at (match_reminders).
--
-- New: get_my_motm_votes, Home's "Vote for man of the match" card: the
-- caller's confirmed (not forfeit) matches whose vote is open, that he
-- played, hasn't voted in yet, and where another player played.

-- log_match_result: as 20261127130200, with too_early before ends_at.
create or replace function public.log_match_result(p_match_id uuid, p_side_a_score integer, p_side_b_score integer,
                                        p_stats jsonb, p_side_a_pens integer default null,
                                        p_side_b_pens integer default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_match public.matches;
  v_sides text[];
  v_side text;
  v_other text;
  v_mine public.match_score_entries;
  v_theirs public.match_score_entries;
  v_own_score integer;
  v_own_changed boolean;
  v_numbers_changed boolean;
  v_max integer := (public.app_rules_now()).match_score_tries;
  v_knockout boolean;
  s text;
begin
  select * into v_match from public.matches where id = p_match_id for update;
  if not found then
    raise exception 'match_not_found';
  end if;
  v_sides := public.match_side_writer(p_match_id, v_uid);
  if v_sides is null then
    if public.match_is_member(p_match_id, v_uid) then
      raise exception 'not_captain';
    end if;
    raise exception 'not_in_match';
  end if;
  if v_match.status not in ('scheduled', 'played') or now() >= v_match.result_deadline_at then
    raise exception 'result_window_closed';
  end if;
  -- Change: logging opens at the end of the match, not at kickoff.
  if now() < v_match.ends_at then
    raise exception 'too_early';
  end if;
  v_knockout := exists (select 1 from public.tournament_fixtures f
                        where f.id = v_match.tournament_fixture_id and f.stage <> 'group');
  perform public.tournament_check_result(v_knockout, p_side_a_score, p_side_b_score, p_side_a_pens, p_side_b_pens);
  if p_stats is null or jsonb_typeof(p_stats) <> 'object' then
    raise exception 'invalid_stats';
  end if;
  -- Stats for a side he doesn't write: those players aren't his.
  for s in select k from jsonb_object_keys(p_stats) k loop
    if s not in ('a', 'b') then
      raise exception 'invalid_stats';
    end if;
    if not s = any (v_sides) then
      raise exception 'not_your_player';
    end if;
  end loop;

  -- One captain writes both sides: his score is the result.
  if cardinality(v_sides) = 2 then
    if not (p_stats ? 'a' and p_stats ? 'b') then
      raise exception 'stats_required';
    end if;
    perform public.match_write_side_stats(p_match_id, 'a', p_stats -> 'a', p_side_a_score, v_uid);
    perform public.match_write_side_stats(p_match_id, 'b', p_stats -> 'b', p_side_b_score, v_uid);
    perform public.match_write_side_attendance(p_match_id, 'a', p_stats -> 'a', v_uid);
    perform public.match_write_side_attendance(p_match_id, 'b', p_stats -> 'b', v_uid);
    insert into public.match_score_entries (match_id, side, entered_by, side_a_score, side_b_score, side_a_pens, side_b_pens)
    values (p_match_id, 'a', v_uid, p_side_a_score, p_side_b_score, p_side_a_pens, p_side_b_pens)
    on conflict (match_id, side) do update
    set entered_by = excluded.entered_by, side_a_score = excluded.side_a_score, side_b_score = excluded.side_b_score,
        side_a_pens = excluded.side_a_pens, side_b_pens = excluded.side_b_pens, entered_at = now();
    insert into public.match_result_submissions (match_id, side, side_a_score, side_b_score, submitted_by)
    values (p_match_id, 'a', p_side_a_score, p_side_b_score, v_uid)
    on conflict (match_id) do nothing;
    update public.matches set score_tries = score_tries + 1 where id = p_match_id;
    perform public.match_confirm_result(p_match_id, p_side_a_score, p_side_b_score, 'agreed', now(), v_uid);
    -- The players who played check it for levels (decision 1l item 11).
    perform public.match_open_score_check(p_match_id);
    return jsonb_build_object('status', 'confirmed', 'tries', v_match.score_tries + 1, 'maxTries', v_max);
  end if;

  -- Two captains: each logs both scores and his own side's stats.
  v_side := v_sides[1];
  v_other := case v_side when 'a' then 'b' else 'a' end;
  v_own_score := case v_side when 'a' then p_side_a_score else p_side_b_score end;
  select * into v_mine from public.match_score_entries where match_id = p_match_id and side = v_side;
  v_own_changed := v_mine.match_id is null
                   or v_own_score <> case v_side when 'a' then v_mine.side_a_score else v_mine.side_b_score end;
  v_numbers_changed := v_mine.match_id is null
                       or (v_mine.side_a_score, v_mine.side_b_score, v_mine.side_a_pens, v_mine.side_b_pens)
                          is distinct from (p_side_a_score, p_side_b_score, p_side_a_pens, p_side_b_pens);

  if p_stats ? v_side then
    perform public.match_write_side_stats(p_match_id, v_side, p_stats -> v_side, v_own_score, v_uid);
    perform public.match_write_side_attendance(p_match_id, v_side, p_stats -> v_side, v_uid);
  elsif v_own_changed or public.match_side_goal_count(p_match_id, v_side) <> v_own_score then
    raise exception 'stats_required';
  end if;

  insert into public.match_score_entries (match_id, side, entered_by, side_a_score, side_b_score, side_a_pens, side_b_pens)
  values (p_match_id, v_side, v_uid, p_side_a_score, p_side_b_score, p_side_a_pens, p_side_b_pens)
  on conflict (match_id, side) do update
  set entered_by = excluded.entered_by, side_a_score = excluded.side_a_score, side_b_score = excluded.side_b_score,
      side_a_pens = excluded.side_a_pens, side_b_pens = excluded.side_b_pens, entered_at = now();
  insert into public.match_result_submissions (match_id, side, side_a_score, side_b_score, submitted_by)
  values (p_match_id, v_side, p_side_a_score, p_side_b_score, v_uid)
  on conflict (match_id) do nothing;

  select * into v_theirs from public.match_score_entries where match_id = p_match_id and side = v_other;
  if v_theirs.match_id is null then
    -- The other captain logs his.
    if v_mine.match_id is null then
      perform public.match_notify(p_match_id, 'match_result_submitted', 'Log the score',
        'The other captain logged the score. Add yours.', array[v_other], false, v_uid);
    end if;
    return jsonb_build_object('status', 'waiting', 'tries', v_match.score_tries, 'maxTries', v_max);
  end if;
  if not v_numbers_changed then
    -- Only his stats changed: no new try.
    return jsonb_build_object('status', 'mismatch', 'tries', v_match.score_tries, 'maxTries', v_max);
  end if;

  update public.matches set score_tries = score_tries + 1 where id = p_match_id
  returning * into v_match;
  if (v_theirs.side_a_score, v_theirs.side_b_score, v_theirs.side_a_pens, v_theirs.side_b_pens)
     is not distinct from (p_side_a_score, p_side_b_score, p_side_a_pens, p_side_b_pens) then
    perform public.match_confirm_result(p_match_id, p_side_a_score, p_side_b_score, 'agreed', now(), v_uid);
    return jsonb_build_object('status', 'confirmed', 'tries', v_match.score_tries, 'maxTries', v_max);
  end if;
  if v_match.score_tries >= v_max then
    perform public.match_dispute_result(p_match_id, now());
    return jsonb_build_object('status', 'disputed', 'tries', v_match.score_tries, 'maxTries', v_max);
  end if;
  perform public.send_notification(c.captain, 'match_score_mismatch', jsonb_build_object(
    'title', 'Scores don''t match',
    'body', format('Check the score with the other captain. %s of %s tries left.', v_max - v_match.score_tries, v_max),
    'matchId', p_match_id))
  from (select distinct coalesce(e.entered_by, ms.captain_profile_id) as captain
        from public.match_sides ms
        left join public.match_score_entries e on e.match_id = ms.match_id and e.side = ms.side
        where ms.match_id = p_match_id) c
  where c.captain is not null;
  return jsonb_build_object('status', 'mismatch', 'tries', v_match.score_tries, 'maxTries', v_max);
end;
$$;


-- get_match_log: as 20261125140100, canLog from ends_at, plus logOpensAt and logOpensLocal.
create or replace function public.get_match_log(p_match_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_match public.matches;
  v_sides text[];
  v_my_side text;
  v_mine public.match_score_entries;
  v_theirs public.match_score_entries;
  v_open boolean;
  v_soon boolean;
  v_correct boolean;
begin
  select * into v_match from public.matches where id = p_match_id;
  if not found or v_uid is null or not public.match_page_visible(p_match_id) then
    raise exception 'match_not_found';
  end if;
  v_sides := coalesce(public.match_side_writer(p_match_id, v_uid), '{}');
  v_my_side := case when cardinality(v_sides) = 2 then 'a' else v_sides[1] end;
  if v_my_side is not null then
    select * into v_mine from public.match_score_entries where match_id = p_match_id and side = v_my_side;
    if v_mine.match_id is not null and cardinality(v_sides) = 1 then
      select * into v_theirs from public.match_score_entries
      where match_id = p_match_id and side = case v_my_side when 'a' then 'b' else 'a' end;
    end if;
  end if;
  -- Change: from ends_at, not kickoff.
  v_open := cardinality(v_sides) > 0 and v_match.status in ('scheduled', 'played')
            and now() >= v_match.ends_at and now() < v_match.result_deadline_at;
  -- New: a captain who must still wait for the end is told when he can log.
  v_soon := cardinality(v_sides) > 0 and v_match.status in ('scheduled', 'played') and now() < v_match.ends_at;
  v_correct := cardinality(v_sides) > 0 and v_match.status = 'confirmed' and v_match.forfeit_side is null
               and now() < v_match.confirmed_at + interval '24 hours';

  return jsonb_build_object(
    'matchId', v_match.id,
    'status', v_match.status,
    'kind', v_match.kind,
    'kickoffAt', v_match.kickoff_at,
    'kickoffLocal', to_char(v_match.kickoff_at at time zone 'Asia/Nicosia', 'YYYY-MM-DD"T"HH24:MI:SS'),
    'venueName', (select v.name from public.venues v where v.id = v_match.venue_id),
    'pitchName', case when v_match.booking_id is not null then public.booking_pitch_label(v_match.booking_id) end,
    'sides', (select coalesce(jsonb_agg(jsonb_build_object('side', s.side, 'label', s.label, 'teamId', s.team_id)
                                        order by s.side), '[]')
              from public.match_sides s where s.match_id = p_match_id),
    'writableSides', to_jsonb(v_sides),
    'canLog', v_open,
    'logOpensAt', case when v_soon then v_match.ends_at end,
    'logOpensLocal', case when v_soon then to_char(v_match.ends_at at time zone 'Asia/Nicosia', 'HH24:MI') end,
    'canCorrect', v_correct,
    'correctionsUntil', case when v_match.status = 'confirmed' then v_match.confirmed_at + interval '24 hours' end,
    'ticksOpen', public.match_ticks_open(v_match),
    'score', case when v_match.status = 'confirmed' and v_match.forfeit_side is null
                  then jsonb_build_object('a', v_match.side_a_score, 'b', v_match.side_b_score) end,
    'myEntry', case when v_mine.match_id is not null
                    then jsonb_build_object('a', v_mine.side_a_score, 'b', v_mine.side_b_score) end,
    'theirEntry', case when v_theirs.match_id is not null
                       then jsonb_build_object('a', v_theirs.side_a_score, 'b', v_theirs.side_b_score) end,
    'tries', v_match.score_tries,
    'maxTries', (public.app_rules_now()).match_score_tries,
    'players', (select coalesce(jsonb_agg(public.match_player_json(mp.id)
                                          || jsonb_build_object('side', mp.side,
                                                                'checkIn', (select a.method from public.match_attendance a
                                                                            where a.match_id = p_match_id
                                                                              and a.profile_id = mp.profile_id),
                                                                'votedMotm', exists (
                                                                  select 1 from public.motm_votes v
                                                                  where v.match_id = p_match_id
                                                                    and v.voter_profile_id = mp.profile_id),
                                                                'avatarStyle', p.avatar_style,
                                                                'avatarKitColour', p.avatar_kit_colour,
                                                                'avatarNumber', p.avatar_number)
                                          order by mp.side, mp.created_at, mp.id), '[]')
                from public.match_players mp
                left join public.profiles p on p.id = mp.profile_id
                where mp.match_id = p_match_id and mp.left_at is null and mp.side in ('a', 'b')),
    'stats', (select coalesce(jsonb_object_agg(x.side, jsonb_build_object(
                'players', (select coalesce(jsonb_agg(jsonb_build_object(
                                'playerId', mp.id,
                                'goals', (select count(*) from public.match_goals g
                                          where g.match_id = p_match_id and g.scorer_player_id = mp.id),
                                'assists', coalesce((select a.assists from public.match_assists a
                                                     where a.match_id = p_match_id and a.player_id = mp.id), 0))
                                order by mp.created_at, mp.id), '[]')
                            from public.match_players mp
                            where mp.match_id = p_match_id and mp.side = x.side and mp.left_at is null),
                'ownGoals', (select count(*) from public.match_goals g
                             where g.match_id = p_match_id and g.side = x.side and g.scorer_player_id is null))), '{}')
              from unnest(v_sides) x(side))
  );
end;
$$;

-- get_my_matches_to_log: as 20261125140100, from ends_at.
create or replace function public.get_my_matches_to_log()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'matchId', x.id,
           'kickoffAt', x.kickoff_at,
           'labelA', x.label_a,
           'labelB', x.label_b,
           'state', case when x.mine is null then 'log' else 'mismatch' end)
         order by x.kickoff_at desc, x.id), '[]')
  from (
    select m.id, m.kickoff_at,
           (select ms.label from public.match_sides ms where ms.match_id = m.id and ms.side = 'a') as label_a,
           (select ms.label from public.match_sides ms where ms.match_id = m.id and ms.side = 'b') as label_b,
           w.sides,
           (select row(e.side_a_score, e.side_b_score)::text from public.match_score_entries e
            where e.match_id = m.id and e.side = case when cardinality(w.sides) = 2 then 'a' else w.sides[1] end) as mine,
           (select row(e.side_a_score, e.side_b_score)::text from public.match_score_entries e
            where e.match_id = m.id and cardinality(w.sides) = 1 and e.side <> w.sides[1]) as theirs
    from public.matches m
    cross join lateral (select public.match_side_writer(m.id, auth.uid()) as sides) w
    where m.status in ('scheduled', 'played') and now() >= m.ends_at and now() < m.result_deadline_at
      and w.sides is not null
      and (exists (select 1 from public.match_sides ms where ms.match_id = m.id and ms.captain_profile_id = auth.uid())
           or exists (select 1 from public.match_sides ms join public.team_members tm on tm.team_id = ms.team_id
                      where ms.match_id = m.id and tm.profile_id = auth.uid() and tm.role = 'captain'))
  ) x
  where x.mine is null or (x.theirs is not null and x.theirs <> x.mine);
$$;

-- New: Home's "Vote for man of the match" (decided by Panos, 30 November).
-- The caller's matches whose vote is open (confirmed by a result, not a
-- forfeit, less than 24 hours since; as get_match_page's motmOpen), that he
-- played (match_played, as cast_motm_vote), hasn't voted in, and where at
-- least one other player played (someone to vote for). Newest first.
create function public.get_my_motm_votes()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'matchId', m.id,
           'kickoffAt', m.kickoff_at,
           'labelA', (select ms.label from public.match_sides ms where ms.match_id = m.id and ms.side = 'a'),
           'labelB', (select ms.label from public.match_sides ms where ms.match_id = m.id and ms.side = 'b'),
           'closesAt', m.confirmed_at + interval '24 hours')
         order by m.kickoff_at desc, m.id), '[]')
  from public.matches m
  where auth.uid() is not null
    and m.id in (select a.match_id from public.match_attendance a where a.profile_id = auth.uid())
    and m.status = 'confirmed' and m.forfeit_side is null
    and now() < m.confirmed_at + interval '24 hours'
    and public.match_played(m.id, auth.uid())
    and not exists (select 1 from public.motm_votes v where v.match_id = m.id and v.voter_profile_id = auth.uid())
    and exists (select 1 from public.match_players mp
                where mp.match_id = m.id and mp.profile_id is not null and mp.profile_id <> auth.uid()
                  and public.match_played(m.id, mp.profile_id));
$$;

-- Grants as before (create or replace keeps them); the new function is the
-- app's.
revoke all on function public.log_match_result(uuid, integer, integer, jsonb, integer, integer) from public, anon;
grant execute on function public.log_match_result(uuid, integer, integer, jsonb, integer, integer) to authenticated, service_role;
revoke all on function public.get_match_log(uuid) from public, anon;
grant execute on function public.get_match_log(uuid) to authenticated, service_role;
revoke all on function public.get_my_matches_to_log() from public, anon;
grant execute on function public.get_my_matches_to_log() to authenticated, service_role;
revoke all on function public.get_my_motm_votes() from public, anon;
grant execute on function public.get_my_motm_votes() to authenticated, service_role;
