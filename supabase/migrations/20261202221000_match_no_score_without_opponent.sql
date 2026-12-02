-- No score without an opponent (decided by Panos, 2 December;
-- docs/specs/match-record.md decision 1l item 12).
--
-- A booking's game goes ahead however few players joined (spec 13, "Short
-- games"), but a game where one side had no Futty player isn't a game to
-- score: nobody is asked to log it, the after-game push isn't sent, and
-- log_match_result refuses it with no_opponent. Nobody logs, so it ends as
-- no_result at its deadline, as before, and the money is unchanged. Levels
-- already never moved in such a game (item 11, "Who moves").
--
-- New: match_has_opponent(match), internal. For a booking's match:
--   a pickup  at least two Futty players (profiles, not guests or venue
--             players) who haven't left. A pickup's players choose their
--             side on the day, so only the booker has a side before it.
--   a named   at least one such player on each side.
-- A match with no booking (league and tournament fixtures) always has one.
--
-- Re-created from their latest definitions, with only that check added:
--   log_match_result       20261130120000_match_log_from_end.sql: no_opponent
--                          after too_early.
--   get_match_log          20261130120000_match_log_from_end.sql: canLog and
--                          logOpensAt/logOpensLocal need an opponent.
--   get_my_matches_to_log  20261130120000_match_log_from_end.sql: Home's "Log
--                          the score" needs an opponent.
--   match_reminders_tick   20261112000758_match_reminders.sql: the after-game
--                          push ("How did it go?") needs an opponent.
-- get_my_motm_votes already needs a confirmed score and another player who
-- played, so it is unchanged.

create function public.match_has_opponent(p_match_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
           when m.booking_id is null then true
           when m.kind = 'pickup' then
             (select count(*) from public.match_players mp
              where mp.match_id = m.id and mp.profile_id is not null and mp.left_at is null) >= 2
           else
             exists (select 1 from public.match_players mp
                     where mp.match_id = m.id and mp.side = 'a' and mp.profile_id is not null and mp.left_at is null)
             and exists (select 1 from public.match_players mp
                         where mp.match_id = m.id and mp.side = 'b' and mp.profile_id is not null and mp.left_at is null)
         end
  from public.matches m
  where m.id = p_match_id;
$$;
revoke all on function public.match_has_opponent(uuid) from public, anon, authenticated;
grant execute on function public.match_has_opponent(uuid) to service_role;

-- log_match_result: as 20261130120000, plus no_opponent.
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
  -- Change: no score for a game with nobody to play against.
  if not coalesce(public.match_has_opponent(p_match_id), false) then
    raise exception 'no_opponent';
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

-- get_match_log: as 20261130120000, canLog and logOpens* need an opponent.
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
            and now() >= v_match.ends_at and now() < v_match.result_deadline_at
            and coalesce(public.match_has_opponent(p_match_id), false);
  -- New: a captain who must still wait for the end is told when he can log.
  v_soon := cardinality(v_sides) > 0 and v_match.status in ('scheduled', 'played') and now() < v_match.ends_at
            and coalesce(public.match_has_opponent(p_match_id), false);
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

-- get_my_matches_to_log: as 20261130120000, only games with an opponent.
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
      and coalesce(public.match_has_opponent(m.id), false)
      and (exists (select 1 from public.match_sides ms where ms.match_id = m.id and ms.captain_profile_id = auth.uid())
           or exists (select 1 from public.match_sides ms join public.team_members tm on tm.team_id = ms.team_id
                      where ms.match_id = m.id and tm.profile_id = auth.uid() and tm.role = 'captain'))
  ) x
  where x.mine is null or (x.theirs is not null and x.theirs <> x.mine);
$$;

-- match_reminders_tick: as 20261112000758, the after-game push only for games with an opponent.
create or replace function public.match_reminders_tick(p_now timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row record;
  v_24h integer := 0;
  v_2h integer := 0;
  v_followed integer := 0;
  v_after integer := 0;
  v_time text;
  v_day text;
begin
  -- 24 hours before.
  for v_row in
    select m.id, m.booking_id, m.kickoff_at, mp.profile_id, v.name as venue_name
    from public.matches m
    join public.match_players mp on mp.match_id = m.id
    left join public.venues v on v.id = m.venue_id
    where m.status = 'scheduled'
      and mp.profile_id is not null and mp.left_at is null
      and m.kickoff_at - interval '24 hours' <= p_now and p_now < m.kickoff_at - interval '2 hours'
      and m.created_at <= m.kickoff_at - interval '24 hours'
    order by m.kickoff_at, m.id, mp.profile_id
  loop
    v_day := public.match_day_word(v_row.kickoff_at, p_now);
    v_time := to_char(v_row.kickoff_at at time zone 'Asia/Nicosia', 'HH24:MI');
    if public.match_notify_once(v_row.id, v_row.profile_id, 'match_reminder_24h', jsonb_build_object(
         'title', 'Game ' || v_day,
         'body', case when v_row.venue_name is null then initcap(left(v_day, 1)) || substr(v_day, 2)
                      else v_row.venue_name || ', ' || v_day end
                 || ' at ' || v_time || '. ' || public.match_roster_line(v_row.id),
         'matchId', v_row.id, 'bookingId', v_row.booking_id)) then
      v_24h := v_24h + 1;
    end if;
  end loop;

  -- 2 hours before.
  for v_row in
    select m.id, m.booking_id, m.kickoff_at, mp.profile_id, v.name as venue_name
    from public.matches m
    join public.match_players mp on mp.match_id = m.id
    left join public.venues v on v.id = m.venue_id
    where m.status = 'scheduled'
      and mp.profile_id is not null and mp.left_at is null
      and m.kickoff_at - interval '2 hours' <= p_now and p_now < m.kickoff_at
      and m.created_at <= m.kickoff_at - interval '2 hours'
    order by m.kickoff_at, m.id, mp.profile_id
  loop
    v_time := to_char(v_row.kickoff_at at time zone 'Asia/Nicosia', 'HH24:MI');
    if public.match_notify_once(v_row.id, v_row.profile_id, 'match_reminder_2h', jsonb_build_object(
         'title', 'Kick-off in 2 hours',
         'body', coalesce(v_row.venue_name || ' at ', 'At ') || v_time || '. ' || public.match_roster_line(v_row.id),
         'matchId', v_row.id, 'bookingId', v_row.booking_id)) then
      v_2h := v_2h + 1;
    end if;
  end loop;

  -- "X play Y tonight": followers of a named team who aren't in the match,
  -- once each (a follower of both teams hears about side a).
  for v_row in
    select distinct on (m.id, f.follower_id)
           m.id, m.kickoff_at, f.follower_id, s.team_id, s.label, o.label as opponent_label, v.name as venue_name
    from public.matches m
    join public.match_sides s on s.match_id = m.id and s.team_id is not null
    join public.match_sides o on o.match_id = m.id and o.side <> s.side
    join public.user_follows f on f.target_type = 'team' and f.target_id = s.team_id
    left join public.venues v on v.id = m.venue_id
    where m.status = 'scheduled' and m.kind = 'named'
      and m.kickoff_at - interval '2 hours' <= p_now and p_now < m.kickoff_at
      and m.created_at <= m.kickoff_at - interval '2 hours'
      and not public.match_is_member(m.id, f.follower_id)
    order by m.id, f.follower_id, s.side
  loop
    v_time := to_char(v_row.kickoff_at at time zone 'Asia/Nicosia', 'HH24:MI');
    if public.match_notify_once(v_row.id, v_row.follower_id, 'followed_team_match', jsonb_build_object(
         'title', v_row.label,
         'body', format('%s play %s %s at %s%s.', v_row.label, v_row.opponent_label,
                        case when (v_row.kickoff_at at time zone 'Asia/Nicosia')::time >= time '18:00'
                             then 'tonight' else 'today' end,
                        v_time, coalesce(', ' || v_row.venue_name, '')),
         'matchId', v_row.id, 'teamId', v_row.team_id)) then
      v_followed := v_followed + 1;
    end if;
  end loop;

  -- After the game: from the end until the result deadline.
  for v_row in
    select m.id, m.booking_id, mp.profile_id
    from public.matches m
    join public.match_players mp on mp.match_id = m.id
    where m.status <> 'void'
      and mp.profile_id is not null and mp.left_at is null
      and m.ends_at <= p_now and p_now < m.result_deadline_at
      and coalesce(public.match_has_opponent(m.id), false)
    order by m.ends_at, m.id, mp.profile_id
  loop
    if public.match_notify_once(v_row.id, v_row.profile_id, 'match_after_game', jsonb_build_object(
         'title', 'How did it go?',
         'body', 'Confirm the score, vote for man of the match and rate the players.',
         'matchId', v_row.id, 'bookingId', v_row.booking_id)) then
      v_after := v_after + 1;
    end if;
  end loop;

  return jsonb_build_object('reminder_24h', v_24h, 'reminder_2h', v_2h,
                            'followed_team_match', v_followed, 'after_game', v_after);
end;
$$;

-- Grants as before (create or replace keeps them).
